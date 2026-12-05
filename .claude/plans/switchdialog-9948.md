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
4. `server.js`: both switch routes watch (agents whose job runs Claude Code, which includes the vendors run through it,
   with a window only, never on a dry-run restart), word
   the start with `switchsettle.startWords`, and send `reached`.
5. `web/index.html`: the wake hello and "Waking them" line only when `reached` is 'prompt' or absent; otherwise the
   engine's sentence shows.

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
(`❯ 1. ...`) is NOT taken by the consent rule (Claude Code's own pickers draw those over a confirm footer too); the card
already reads it needs_you through drawsOptionMenu, and the watch asks drawsOptionMenu itself on a screen with no input
box, so it still answers 'dialog'. A different footer with un-numbered rows matches neither: the watch then answers
'unsure', said plainly, never "ready". What would
change my mind: a real capture that matches neither shape. Capturing it is kosmos#10005.

## Known residual: a dialog drawn late

'prompt' means the input box held steady for 3 s on the new session, not that no dialog can still appear. A notice
drawn after that (for example once a rollout flag loads) is not seen by the watch, so the switch says the old words and
the page sends its hello. The hello is still not typed into it: on a just-started (idle, never-turned) card,
claudeMenuRefusal reads the screen and refuses on any startup dialog.

## Deferred review points

- The watch's reads are synchronous tmux calls on the board's thread (two per second, each bounded by the tmux call's
  own limit), for at most 25 s per switch: the same shape as every other capture the board makes.
- The switch route waits for its answer; the board has no request cutoff (it only logs slow requests), and the page
  keeps the switch button disabled meanwhile.
- The watch is opt-in (`watch: true`): the board page (model and provider switches) and both CLIs' `agent model` ask
  for it (the CLIs have no provider switch); every other client (the iPhone app, whose
  requests give up after 15 s of silence; scripts) is answered at once with today's words, no `reached`, and the page-
  side typing refusal still keeps any hello out of a dialog. Rejected: answering at once and reporting `reached` later
  (a second channel for one sentence), and a shorter budget (a healthy start plus the steady window is near 15 s).
- Remote (Kosmos+ relay) path: the relay waits 120 s for a board's answer (kosmos-relay proxy.rs
  BOARD_RESPONSE_HEAD_TIMEOUT, as engine/orgchartkeys.js records), well above the 25 s watch.
- No hello at 'unsure' is a deliberate trade: a healthy but slow start (over 25 s), or a pane pid that cannot be read
  after the restart, now gets "look at it before you send it anything" and no automatic hello, where it used to get
  the hello. Chosen because 'unsure' cannot tell slow from stuck, and the sentence beside a hello must not say the
  opposite of what the page does. What would change it: measured start times showing healthy starts over 25 s.
- The typing refusal also covers any un-numbered Claude Code list drawn over a confirm footer, not only startup
  notices. A refusal to type at a screen whose Enter takes a highlighted option is the safe direction.
- A numbered menu left open on a restarted session reads 'dialog' in the watch: on a session seconds old, anything
  waiting on Enter is something the person should look at before a message lands in it.
- The switch's dialog sentence says to answer in the terminal, also for the imports question, whose card refusal
  offers "Continue without them" on its page too. The terminal answer is right for both; one sentence for every dialog.
- The generic rule reads any picker left open over a confirm footer (a `/model` menu) as needs_you: it waits on Enter,
  so that is intended. Output that merely quotes such rows is not taken while the input box is drawn below it (tested).
  A screen whose very last row is a quoted footer, with no input box at all, would be taken; Claude Code draws its box
  while working, so that needs a screen nobody has seen.
- The two routes arrange the watch differently (an `if` in the model route, a ternary in the provider route) because
  the provider route's watch must sit above its forgetAgent block (lastworked-5959 pins that block within 600 chars
  of the restart). Same decision, same helper.
- A switch on a STOPPED agent is not watched: with no window before the restart there is no target to read. It keeps
  the old words and the page's hello; the typing refusal still keeps that hello out of any startup dialog. What would
  change it: the target a restart creates being derivable before the restart without the card.
- The generic rule runs in `classify` before the numbered-menu and question-menu readings, so a future Claude Code
  menu drawn un-numbered over "Enter to confirm" would get the generic sentence rather than a more specific one. No
  current fixture has that shape (permission and question menus are numbered or end in other footers); needs_you and
  no typing either way.
- One reading of a startup screen (status.startupMenuIn: the consent family, or a numbered menu with no input box) is
  shared by the watch and the typing refusal on a just-started card, so they never disagree. A numbered menu is
  worded with the generic sentence in the switch, where the card may name it more exactly (an approval, a question):
  the switch's job is only to say "it stopped at a question, answer it first".
- Both routes are driven end to end in server.switch-model-5429.test.js (pid and capture injected).
- A second pid change during the watch (a second restart that respawns the pane, such as a second switch) starts the steady window over, so 'prompt'
  is always one session's 3 s.
- The watch runs only when the job the switch wrote names Claude Code; a job that cannot be read is not watched.
- Two switches of one agent at once (two CLI calls; the page disables its button) can each watch the other's restart;
  each answer is still about one new session, never the old frame. Not guarded otherwise.
- The folder-trust dialog is read first, as `classify` reads it, so the switch keeps "the default answer exits".
- The watch's 'prompt' needs the input box within the screen's last 25 rows: a box left in the capture's scrollback
  above an unread screen does not count.
- A dialog drawn inside a box border (`│ ❯ ... │`) does not meet the generic rule; the watch then says 'unsure'.
- Under the tests' zero budget the 'unsure' sentence says "within 0 seconds"; production never runs below 25 s.
- After "Write handoff, then switch", no hello means no pickup either: the line then adds that the handoff is written
  and should be read once the agent is at its prompt. Rejected: keeping the pickup pending until the prompt shows (a
  second watcher on the page, for a case the sentence already covers).
- The watch's target lookup is one roster read (`safeRoster`), the same one every command route makes through
  commandGate, made once per switch beside a restart that costs more.
- The account move has the same old sentence after its own restart: kosmos#9984, reusing switchsettle.
- Labels belong to the live dialog: the auto-compact label only while the live highlighted row is one of its own
  answers (Use / Keep), and the Bypass label only for a dialog let in by its own `No, exit` / `Yes` rows, never by
  the generic rule alone (its words can be any row: a mode footer, an agent's sentence). A dialog with a `Yes` row and
  the words "bypass permissions" in an earlier row can still take the Bypass label, as it could before this branch.
- A switch that stopped at a question (or was not seen at its prompt) shows Close at once, not the gold Done: the person
  still has something to do. The engine's sentence carries what.
- A pid unreadable before the restart lets any later pid count. Kept, not dropped to "no watch": the restart replaces
  the pane synchronously before the first read, and 'prompt' needs the box for 3 s; dropping the watch would bring back
  the old false "ready" every time the read fails.
- The idle composer is told from an option row by its no-break space (composerText's own key, used across the board).
  A composer drawn with a plain space over a confirm footer would read as a dialog: needs_you and no typing, the safe
  side.

## Validation

- `node --test engine/switchsettle-9948.test.js`: all pass, with controls: reverting chat.js reds the two refusal tests;
  turning the generic rule off reds six.
- `server.switch-model-5429.test.js` drives the provider route end to end with the pane's pid and capture injected:
  'dialog', 'prompt', and (control) a pid that never changes reads 'unsure'.
- Switch, page and chat suites: lastworked-5959, server.switch-*, cli.agent-model-8666, web.change-dialog,
  engine/status*, engine/chat*, engine/trust*: green, except load-timing tests that pass alone (load average 52).
