# moveoff-9795: the "Move agents off an account that is running out" setting says one thing at a time

Card: kosmos#9795 (Splinter, from Josh 2026-12-03 08:03: "What is all this text? Can we do something to make all this
go away? It just looks terrible."). Layout decided on the card.

## What the row shows now
- The toggle, and one line: "When an account gets close to its weekly limit, Kosmos moves idle agents to one with more room."
- At most ONE status line, only when it needs the person:
  1. the setting could not be read: "We could not read this setting just now.";
  2. an account whose login stopped (the engine's at-risk entry of kind login): "work@example.com's login expired.
     [Sign in again]", the row's own word (Mona Lisa's design review). The button is the account row's own sign-in
     (openAcctReauth). Two or more: "The logins for X and Y expired.", and the button signs in the first; its repaint
     brings the next;
  3. the switch here cannot work because readings, the record, or moves are switched off where Kosmos is started.
  Nothing when all is well.
- The last real move, one line: "Moved Echo to work@example.com, Nov 28." ("today" when it is today).
- "Show history", closed: the mover's lines, newest first, as before. Opened, the link says "Hide history", and a
  repaint of the list (the switch, a sign-in, Check now) keeps it open, and keeps focus on its link or on Sign in again.
- Below "+ Add a provider" (Josh on the card, 12-03 08:14), so nobody scrolls past the switch to add a provider.

## Off the screen (still in the record and the engine's reads)
Would-move and would-have-moved lines, "was seen working", "Kosmos could not check everything", the count of agents
Kosmos did not start (each account's own box still says it, #8048), "Nothing to move right now", the moving/recording
header sentences, the "Lately" heading, and the dry-run hint.

## Engine (challenge round 1)
engine/autobalance-sweep.js recent() sends Settings its newest 10 record lines. They used to include decision lines and
"was seen working" lines, which Settings no longer draws, so ten of them could push the last real move off the screen.
recent() now sends only the mover's lines Settings draws, and when the newest move that changed accounts is older than
those ten, it is sent after them as the oldest. The record file itself is unchanged. Test:
engine.autobalance-recent-9795.test.js (2 of its 4 fail on main's engine; the 2 controls pass there).

## Decided
- "Sign in again", not the card's "Sign in": the account rows above use "Sign in again" for the same action, and the
  button opens exactly their flow. Changing the word is one string if Josh prefers the card's.
- The switch-off-outside lines stay as status lines: without them the switch looks on and nothing happens, which is a
  thing the person needs to know. "Could not write its record" (movePaused) is dropped: it clears itself and the person
  cannot act on it.

## Tests
- web.autobalance-quiet-9795.test.js (new): the status-line rules, the last move, the closed history, markup as text,
  the one-line description.
- web.autobalance-off-outside-8841.test.js: the outside lines as the status line.
- web.autobalance-outside-8048.test.js: the setting no longer counts outside agents; the account box tests unchanged.
- docs/browser-checks/render-autobalance-7152.js: rewritten to this design, Chromium and WebKit, 1100 and 390; adds a
  real tap on Show history and on Sign in again. 116 PASS on the branch; 60 FAIL against main's page (the control).
- docs/browser-checks/mobile-shots.js: settings-autobalance-9795 and settings-autobalance-history-9795 replace the
  #8048 outside-count screen, for the design shots.

## Weakest premise
That the mover's skip lines ("did not move echo, because it was working") belong in the history. They are not the
card's "was seen working" lines (those stay off); they say why a move did not happen, behind a closed Show history.

Settled by Mona Lisa (design review, 2026-12-03 08:35 CST): the skip lines stay inside the closed history, because
they say why a move did not happen, which is what a person opening the history is looking for.

## The record trim (challenge rounds 6 and 7)
The record keeps its newest 500 lines. It now also keeps the newest move that changed accounts, as its oldest line,
marked keptFor 'settings', so Settings never loses "the last real move" to churn. The mover's rebuild skips that
marked line: its works or released line may have been trimmed, and it must never be watched again.

## Status-line wording, per the account row
login ended (no stop time ahead): "X's login expired." / ended with agents working until a stop time: "X's sign-in
has run out." / refused or signed out: "X is not connected." / a usage call refused while the row reads Working:
"X needs signing in again." Two or more: "The logins for A and B expired." when all ended, else "A and B need
signing in again."
