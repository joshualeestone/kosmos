# kosmos#10034: no "always allow" on a prompt Claude Code asks again anyway

**Posture:** production. Built during Splinter's 12-05 PR hold: committed locally, backed up as a tag, PR opened when
the hold is off.

## Goal
On Claude Code's "sensitive file" permission prompt (a write under .git or .claude, a shell profile), the agent's page
offered "Yes, and always allow access to <folder>/.git from this project" and, armed, said "This one changes what the
agent may do from now on." Claude Code's own safety check asks again on the next command whatever rule was saved
(measured on 2.1.337 on #6172's real look, on the board and on the agent's own screen alike). The sentence was false.

## Done when
1. On a prompt whose box gives Claude Code's sensitive-file reason, the page and the phone draw Allow and Deny (and any
   other option) but no saved-rule option ("Yes, and always allow ...", "Yes, and don't ask again ...").
2. A press of that option (an older page) is refused before any key, with a sentence saying why; nothing is sent.
3. Every other prompt is unchanged: its always-allow choice is still served and still takes two presses.

## Design
- **The engine marks, the thread route leaves out.** `status.claudePermissionPrompt` reads the box (the lines between
  its top rule, or the agent's last transcript line, and the question, joined so a wrapped sentence still matches) for
  Claude Code's two sentences for this check, taken from its own code (2.1.337): "... which is a sensitive file." and
  "... resolves near a sensitive file ...". On a match each saved-rule option gets `asksAgain: true` (still `lasting`).
  `chat.optionsIn` carries the mark. The thread route serves the options without the marked ones, AFTER `dmPressable`,
  which compares the two menu readers' whole lists; so Allow and Deny stay pressable.
- **One server change covers the web page and the iPhone app**: both draw what the route serves (the app accepts a gap
  in the numbering, as the page does). No client change.
- **The press path refuses `asksAgain`** before the lasting-confirmation check, so a confirmed press from an older page
  is still refused, 409, nothing typed.
- **Card option 1** (the card author's pick): do not draw it. Rejected option 2 (keep it, reword the armed sentence):
  a button that does what "Yes" does, with a sentence explaining that it does not do what it says, is more words for
  nothing. Rejected option 3 (leave it): the sentence is false.

## Not changed, named
- **Mode switches** ("switch to auto mode", "accept edits") on a sensitive prompt keep their button: Claude Code marks
  this check classifier-approvable, so auto mode may well change what happens next; not measured, so not touched.
- **The claude_config kind** (a write to Claude's own settings) uses Claude Code's generic "... but you haven't granted
  it yet." sentence, which ordinary prompts use too: it cannot be told apart by its words, so it is not marked.
- **A lasting option on an ordinary command prompt** (the card's "not known"): unchanged, unmeasured.

## Weakest part, named
The test screen is BUILT, not captured: the real 2.1.296 Bash capture with its reason line replaced by Claude Code
2.1.337's own sentence and option 2 by the label the card measured. The sentence comes from the shipped binary, and the
card's capture said "sensitive file", but the exact line layout on a 2.1.337 sensitive prompt is not in hand. A layout
that put the reason outside the box's top rule would leave the button drawn (today's behaviour), never hide a true one.
What would change my mind: a capture showing the reason drawn above the rule, or other words.

## Tested
- server.sensitive-asks-again-10034.test.js (5): the mark on the sensitive prompt, wrapped and with the other sentence
  and wording; controls (no reason; the label alone; the sentence above the box in the transcript); optionsIn and the
  card (Allow and Deny kept); the thread serves 1, 3, 4 (control: 1-4 on the ordinary prompt); the press of 2 refused
  with nothing typed, Allow still goes (control: the confirmed press goes on the ordinary prompt).
- Controls: main's code fails 4 of 5 (the passing one is the controls test). Each server arm removed alone fails its
  own test (the route filter: the thread test; the press refusal: the press test).
- Neighbours: every test file naming claudePermissionPrompt, optionsIn, permissionCard, claudeAnswerableMenu, lasting,
  phonePermission or dmPressable (28 files) plus this one: 1045 tests, 1044 pass, 0 fail, 1 Windows-only skip.
