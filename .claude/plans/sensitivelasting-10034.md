# sensitivelasting-10034: no "always allow" on a prompt Claude Code asks again anyway

Card: kosmos#10034 (claimed:raiden). Built by Raiden on Mortals, 2026-12-05. The design and most of the code are
Scorpion's (branch `sensitive-asks-again-10034`, built in parallel, claim withdrawn, offered for this branch); Raiden's
first build keyed on the option's label alone and is replaced, for the reason measured below.

## The defect, as measured

Claude Code's "sensitive file" prompt (a write under `.git`, `.claude`, a shell profile) offers "Yes, and always allow
access to <folder> from this project". The agent's page offers it as a lasting choice ("This one changes what the agent
may do from now on"). Chosen, the next request of the same kind asks again: Claude Code's own safety check ignores the
saved rule. Measured by Renet on #6172's real look, and again by Raiden on 2.1.337 in a scratch repo (below).

## Measured today, Claude Code 2.1.337 (a throwaway session, its own tmux socket, a scratch git repo)

- `.git` write, manual mode: the box draws "│ Claude requested permissions to edit <path> which is a sensitive file."
  above the question; four options (Yes / Yes, and always allow access to <proj>/.git from this project / Yes, and
  switch to auto mode / No). Option 2 chosen: the next `.git` write asked again; no settings file written.
- The same in accept-edits mode: asked again.
- A write to a folder OUTSIDE the project, accept-edits mode: the SAME label, no sensitive-file sentence. Option 2
  chosen: the next write there did NOT ask. So the label alone cannot decide; the box's reason does.
- (Manual mode asks for every write, in the project too, so an outside-folder test there proves nothing either way.)
- Claude Code's own code (the installed binary) builds that label for any suggested folder, and writes the reason
  sentence only for its safety check ("... which is a sensitive file." and "Path '...' resolves near a sensitive file
  under quote-stripping ...").

## Finished means

On a prompt whose box gives the sensitive-file reason, the page and the phone draw Yes, the mode switch and No, never
a saved-rule choice; a press of one (an older page) is refused before any key. Every other prompt, the outside-folder
one included, is unchanged. Each part has a control, and the real 2.1.337 screens are the fixtures.

## What changed

- `engine/status.js`: `claudePermissionPrompt` reads the box (from the question up to its top rule or the agent's last
  transcript line, joined so a wrapped sentence matches) for `CLAUDE_SENSITIVE_REASON`; on such a prompt, options
  matching `CLAUDE_SAVED_RULE_OPTION` ("Yes, and always allow ...", the one rule measured as ignored) are marked `asksAgain`
  (still `lasting`). The full list is kept, so both menu readers still agree (dmPressable compares them whole).
- `engine/chat.js` `optionsIn`: carries `asksAgain`.
- `server.js`: the thread route leaves `asksAgain` options out of what it serves; the press route refuses one with a
  409 before any key ("... that choice would not last. Allow it once, or deny it. Nothing was sent.").
- `test-support/claude-screens/permission-prompt-sensitive-git-2.1.337.txt` and
  `permission-prompt-outside-folder-2.1.337.txt`: the two captures, cut to the prompt, the scratch path renamed.

## Decided, and rejected

- The card's option 1 (do not offer it). Rejected: option 2 (keep it, reword the note): a button that does what Allow
  does with a sentence saying so.
- Keyed on the box's reason, not the label. Rejected: Raiden's first build (label only): it would also hide the
  outside-folder choice, which lasts (measured above).
- The mode switches ("switch to auto mode", "accept edits") and "Yes, and don't ask again for <command>" keep their
  buttons on this prompt: only the folder rule was measured as ignored. A command rule may well last (it is not a
  folder), so hiding it would repeat the label-only mistake in another form.
- Served-list filter in the thread route, after dmPressable, rather than dropping the option in the reader: the two
  readers keep comparing whole lists, and the press route can name why it refuses.

## Weakest part, named

Only the `.git` kind was captured. The other sensitive paths (`.claude`, shell profiles) and the quote-stripping
sentence are matched from Claude Code's own strings, not from a screen. If a future Claude Code words the reason
differently, the choice is offered as before (lasting, two presses): today's behaviour, not a new harm. If a future
Claude Code keeps the choice, this should go. What would change my mind: a capture of either.

## Validation

- `server.sensitive-asks-again-10034.test.js`: 8 tests (5 from Scorpion's branch on a built screen, 2 on the real
  captures, 1 on the order of the two refusals),
  with controls: no reason, no mark; a reason above the box (the transcript) is not the prompt's; the outside-folder
  capture keeps option 2 and a confirmed press of it goes out. Against main's code 6 of the first 7 fail (the control passes). Putting the asks-again guard after the
  second-press check reds the order test.
- Permission-prompt suites, 70 files (engine/chat, chat.menuhold-5743, chat.permcard-6727, permgrow-8952,
  stalereport-nudge-5959, server.permcard-6727, server.permission-answer-6054, server.permission-request-7020,
  server.phonenotice-permission-7017, server.question-menu-5406, server.selfexpiring-9001, status.permscroll-8952,
  this file, and the 57 engine/status*.test.js), through the heavy queue: 972 tests, 971 pass, 0 fail, 1 skipped.
- A wrapped reason drawn behind the box's "│" frame: removing the frame strip reds the wrapped test (the others pass).
