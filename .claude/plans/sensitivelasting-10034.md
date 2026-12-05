# sensitivelasting-10034: the page no longer offers a lasting choice Claude Code does not keep

Card: kosmos#10034 (claimed:raiden). Built by Raiden on Mortals, 2026-12-05.

## The defect, as measured on the card

On #6172's real look (Claude Code 2.1.337), an agent out of bypass mode that runs a command writing under `.git` gets
Claude Code's "sensitive file" prompt: 1. Yes / 2. Yes, and always allow access to <folder>/.git from this project / 3. No.
The agent's page offers option 2 under Show details and, on its first press, says "This one changes what the agent may
do from now on. Press it again to choose it." After the second press the command runs and the next command of the same
kind prompts again. Pressing 2 on the agent's own screen, with no board involved, did the same, and no settings file
was written. So the sentence is false for this kind.

## Finished means

The sensitive-file prompt reaches the page, the phone apps and the answer routes as Yes and No only. A press of its
option 2 is refused with nothing sent. Every other lasting kind is served exactly as before. Each part has a control.

## What changed

- `engine/status.js` `claudePermissionPrompt`: options whose whole label (wrapped lines joined) matches
  `SENSITIVE_ACCESS_OPTION` (`Yes, and always allow access to <x> from this project`) are left out of `options`.
  The others keep their numbers (No stays 3); `count` stays what the screen draws (nothing reads it outside the reader).
- Every client and route reads options from this one function (chat.optionsIn for the thread, claudeAnswerableMenu
  for the key path and dmPressable), so they stay in agreement: the buttons drawn are the ones the key path accepts.

## Decided, and rejected

- The card's option 1 (do not draw the button), its author's pick too. Rejected: option 2, keeping the button with a
  sentence saying Claude Code may ask again (more words for a press that changes nothing measured), and option 3,
  leaving a false sentence.
- In the engine, not the page: one change reaches the web page, iOS and Android, and the answer routes refuse the press
  too. Rejected: a page-only filter (the phones and a hand-made POST would still offer or accept it).
- Matched on the option's own label, not the question line: the label is what was recorded, and it names the kind.

## Weakest part, named

The label was recorded on 2.1.337 by its words only (the #6172 comment). The test screen is the 2.1.296 Bash capture
with those rows put in; the real 2.1.337 screen is on another fleet Mac. If Claude Code words the option differently
(another tail than "from this project"), the rule does not match and the option is served as before: lasting, with the
second press. That is today's behaviour, not a new harm. If a later Claude Code does keep this choice, the rule should
go. What would change my mind: a capture showing the choice kept.

## Not covered

- The ordinary "don't ask again for: <cmd>" kind: whether Claude Code keeps it is not measured (Kosmos's hook answers
  those before a prompt shows). Kept as it is, with its second press.

## Validation

- `server.permission-answer-6054.test.js`: four new tests. The reader and the thread serve [1 Yes, 3 No]; a press of 2,
  even with the page's confirmation, is refused and sends no key; No goes as 3; a wrapped folder path is still left out.
  Control: the "don't ask again" screen keeps [1, 2 lasting, 3 lasting, 4], and a label one word off keeps option 2.
  Reverting engine/status.js reds the three targeted tests; the control stays green.
- Permission-prompt suites (chat, permcard, menuhold, permgrow, phone notice, question menu, self-expiring, status*):
  see the PR.
