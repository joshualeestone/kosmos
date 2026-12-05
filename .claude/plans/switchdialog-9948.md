# switchdialog-9948: a switched agent stopped at a provider's startup question is said, not called ready

Card: kosmos#9948 (claimed:raiden). Built by Raiden on Mortals, 2026-12-04.

## The defect, as measured on the card

After `kosmos agent model`, the switch answered "it is starting again now, and it will look idle until you say
something to it". Twenty-five seconds later the agent was not at its prompt: Claude Code (2.1.337) had opened a
one-time question about its new auto-compact default and was waiting for Enter. A message sent then would have
answered that question.

## Finished means

A model or provider switch onto Claude Code ends with one of three plain answers, from the NEW session's screen:
at its prompt (the old words), stopped at a question (said, with what it asks and where to answer it), or not seen
reaching its prompt within 25 seconds (said). The card reads such a question as needs_you, and no message (the
page's wake hello included) is typed into it. Each part proved with a control.

## What changed

1. `engine/status.js`: the consent-dialog detector also accepts a confirm footer as the LAST row with a highlighted
   option row (`❯` + plain space) above it, whatever the options say. The auto-compact notice gets its own label.
   `startupDialogIn(text)` reads a raw capture the way `classify` does. `panePid(target)` reads a pane's pid.
2. `engine/chat.js`: `claudeMenuRefusal` refuses on any startup dialog, both on the idle never-turned read (where the
   imports question was already caught) and on the needs_you/working read.
3. `engine/switchsettle.js` (new): reads the pane pid before the restart, then watches the new session (different
   pid) for up to 25 s: steady input box for 3 s is 'prompt', a dialog on two reads is 'dialog', else 'unsure'.
4. `server.js`: both switch routes watch (Claude Code agents with a window only, never on a dry-run restart), word
   the start with `switchsettle.startWords`, and send `reached`.
5. `web/index.html`: no wake hello and no "Waking them" line when `reached` is 'dialog'; the engine's sentence shows.

## Decided, and rejected

- Kosmos does NOT press anything at the dialog. Rejected: pressing Enter or Esc on the default. The trust dialog's
  default is "No, exit" (ends the session), Codex's hooks dialog trusts everything on a keypress, and what the
  auto-compact question asks is the person's choice. The card allowed either; saying it is the one that cannot harm.
- Rejected: pre-seeding Claude Code's config so the notice never shows. Version-specific, it answers the person's
  question for them, and it covers one notice, not the next.
- The watch blocks the switch's answer for up to 25 s (usually under 10). The CLI's POST allows 300 s; the page shows
  "Changing…" meanwhile.

## Weakest part, named

The auto-compact dialog's on-screen layout is NOT captured: the rollout that shows it did not reach this Mac's
accounts (tried Opus 5.5, Fable 5.2 and the 1M variant on an account that had not seen it). Its words come from the
CLI's own strings; its layout is assumed to match the trust dialog captured on the same version the same day
(un-numbered rows, `❯ ` on the highlighted one, "Enter to confirm · Esc to cancel" last). A numbered form
(`❯ 1. ...`) matches the same rule. A different footer (say "Enter to select") does not: then the watch sees no input
box and answers 'unsure', said plainly, never "ready". What would
change my mind: a real capture that matches neither shape.

## Validation

- `node --test engine/switchsettle-9948.test.js`: 15/15, with controls: reverting chat.js reds the two refusal tests;
  turning the generic rule off reds six.
- Switch, page and chat suites: lastworked-5959, server.switch-*, cli.agent-model-8666, web.change-dialog,
  engine/status*, engine/chat*, engine/trust*: green, except load-timing tests that pass alone (load average 52).
