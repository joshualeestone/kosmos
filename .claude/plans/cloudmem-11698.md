# cloudmem-11698: read Claude Code's cloud memory question, and never type into it

Card: kosmos#11698 (product half). The fleet half (restart-bot.sh naming the dialog) is outside this repo.

## What was measured (2026-12-21)

- An agent the Kosmos runner restarted on Claude Code 2.1.354 came up on a new startup dialog,
  "Turn on cloud memory for local sessions?", with "Yes, turn on" highlighted and "Not now" below it.
  Its footer is "enter to select · esc to close" (captured from the pane). Whether any other Claude Code screen draws
  the same footer is not measured: the binary holds "esc to close" once, but the footer is assembled from parts.
- Fed that screen, `status.classify` said unknown ("nothing on its screen says what it is doing") and
  `startupMenuIn` / `startupDialogIn` said null. So `chat.js`'s typing refusal (kosmos#9948) did not fire, and a
  message typed into the agent would press Enter on "Yes, turn on", sending the account's memories to the cloud.
- Control: the same screen with the older footer ("Enter to confirm · Esc to cancel") read needs_you. So the footer
  alone was the gap.

## The change

- `engine/status.js`: `CONSENT_PROMPT_CONFIRM` also takes exactly "enter to select · esc to close" (case-insensitive,
  nothing after it). Every reader of the consent family (classify, startupDialogIn, startupMenuIn, the typing refusal)
  picks it up from that one constant. A footer ending "esc to cancel" stays with Claude Code's own picker readers.
- A labelled heading, `CLOUD_MEMORY_BECAUSE`, gated like the auto-compact entry on the live highlighted row being one
  of the question's two answers. Exported for the tests.
- Kosmos never presses an answer: the answer is the person's (Splinter's call on the card: cloud memory stays off,
  and that is for a person to choose on the screen, not for the board).

## Rejected

- Pre-answering the question by writing Claude Code's config, as `engine/trust.js` does for the trust and bypass
  prompts. The two keys that seem to hold the answer (`memoryMoveInvite`, `memoryMoveNoYes`) are undocumented: the
  Claude Code docs say nothing about the dialog, the keys, or whether "Not now" lasts (one config shows a quiet
  period that ended an hour after the answer). trust.js writes keys the CLI documents; writing guessed keys could
  turn cloud memory on, or be ignored, and the choice also seems to be sent to the account. Revisit if Claude Code
  documents a setting.
- `CLAUDE_CODE_DISABLE_AUTO_MEMORY`: documented to turn auto memory off entirely, which agents rely on.

## Weakest premise

That this footer belongs only to this question. Another screen drawing it over a highlighted row would now read
needs_you (generic reason) and refuse typing: the safe side, and deliberate.

That the footer is drawn the same in a narrow pane. A wrapped footer reads as no dialog (the CONTROL test shows that
direction), which is the old behaviour, not a new harm.

## Tests

`engine/cloudmemory-11698.test.js`: the captured screen, both highlights, footer controls, heading-only negatives,
and the typing refusal on a just-started card and a needs_you card, with a typed-into control. Against main's
status.js, 4 of its 7 fail (the needs_you card is typed into).
