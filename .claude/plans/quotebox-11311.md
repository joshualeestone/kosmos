# kosmos#11311: text left unsent in the input box is not the agent asking

**Seen 2026-12-16 CST:** the phone said "Splinter asked you something" with no question open. A message quoting another agent's dialog had
been left unsent in that agent's input box, and the board read the quoted menu as the agent's own.

**Cause, measured:** the saved screen, read by `status.classify` from main, is `needs_you` ("it is asking you something") and
`chat.questionIn` finds a question. Controls: the same screen with an empty box, and with ordinary unsent text, are idle with no question.

**Change:** `status.withoutUnsentText` blanks the text inside Claude Code's input box, and three readers use it: `classify`,
`chat.questionIn`, and `startupMenuIn` (the typing refusal on a just-started card, which was fooled by the same screen). Every rule after
that step in `classify` is covered, so unsent words about a usage limit or a failed sign-in no longer count either.

**A long text scrolls.** On the real screen the box's first row was out of sight and its top edge read "─── ↑ N more ───". A first
version that only knew the unscrolled box passed its own test and still got the real screen wrong.

**Why the box only, and not a menu above it.** Existing tests hold that a menu above a live box still reads as asking ("blocked beats
busy"), and showing a blocked agent as fine is worse than a false alarm. So a dialog quoted in the conversation itself still reads as
asking, as before. The message that caused this no longer quotes dialogs.

**What keeps a real dialog safe:** the box needs its top rule, its mark or the "more" edge, rows indented by two, a bottom rule, and the
prompt's own footer below. A dialog replaces that footer. Every recorded dialog in `test-support/claude-screens` comes back unchanged,
and a test holds that.

**Weakest premise:** that a dialog always replaces the prompt's footer. The code already rests on it (the idle rule in `classify`).

**Left as it is:** a box whose top edge is out of the captured rows, and other providers' prompts.

**Tested:** `engine/status.unsenttext-11311.test.js`, the saved screen, and a throwaway board with a control (results on the card).
