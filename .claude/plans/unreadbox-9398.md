# unreadbox-9398: say which way a placed line was confirmed, and show the screen when the box was unreadable (kosmos#9398, slice 1)

## Finished looks like
The next time a first message to a just-started Claude agent is placed and lost, the board has already recorded
(a) on the message's row, whether its box emptied after the Enter or could not be read, and (b) in board.log, one line
naming the agent and, for an agent that has never taken a turn, the bottom of its screen, redacted. Nothing a person
sees changes.

## Measured (card #9398 and its comments)
6 of 55 release-check first messages on Mortals were recorded placed and never reached Claude Code. Their stored rows
carry state, because, paneState and paneNote only: `confirm` (kosmos#8021) is dropped by appendMessage, so the rows
cannot say whether the box emptied ('sent') or could not be read ('unread', kosmos#6436: "a dialog drawn over it").

## Change (engine/chat.js)
- appendMessage keeps `confirm` when it is one of the five words chat.js writes, and `enterRetried` when true.
- settle's 'unread' branch calls noteUnreadAfterEnter: one stderr (board.log) line. For an agent that has never taken a
  turn (selfreport.turnTakenOf false) it adds:
  - a description of its screen that copies NONE of its text: how many rows, how many are shaped like a menu option,
    whether those are numbered 1 to n in order, and which position is selected;
  - one look 20 s later (an unref'd timer, only on this branch, only for a never-turned agent): a second line says
    the agent has still taken no turn (most likely lost), took one since (a line went, this one or another), or that its
    record cannot say (removed, or unread; never read as "went", review 7). Both lines name the line's `at`.
  It never throws.

## Why this shape (review rounds 1 to 6)
Each round found screen text carrying a person's words to the log: their prompt and a display name (1), an
organization name and short pieces beside a border (2), short items of a numbered list they sent (3), a client folder
or person named inside a menu option, which the redactor does not remove (4), the option numbers themselves, which can
spell a phone number (5). So nothing captured from the screen is printed. Round 6 then showed the screen cannot tell a
dialog drawn over the box from Claude Code's echo of a line the agent took ("\u276f 1. ..." looks the same either way),
and a list of screen words fired on ordinary prose, so the labels were dropped and the turn look added: the turn, not
the screen, says whether the line went.

## Not in this slice (stated, not missed)
- Rows rewritten later (updateDmDelivery for a held line typed by the sweep, retryDmFinish for Try again) still
  rebuild delivery without `confirm`. A release-check first message is a plain append, which is the case this slice
  is for.
- The earlier-line press and pressRememberedNow run their own watch and write no line on an unread box; a first
  message has no remembered line.
- The counts include the agent's own echo rows when the line went; the second line says which case it was.
- No action on a loss: slice 2, once the next loss's two lines show which branch it took.
- An agent re-made under a name whose record already has turns (records outlive a removal; turnTakenOf caches a true)
  is never "never turned", so it gets only the bare line. The release check names its agents with the time
  (tools/staging-agent-online-check.sh), so its names do not repeat; not confirmed for every one of the 55 runs.
- An agent whose SessionStart `started` row has not landed yet reads null, not "never turned", and gets only the bare
  line. Measured on the six losses (Mortals selfreports): `started` was written 4.7 to 9.9 s before the line was placed
  in every one, so the target case is covered.
- Several unread deliveries to one never-turned agent set one timer each (bounded by the deliveries; each pairs with its
  own first line by `at`). Agents that have taken a turn get only the bare first line, one per unread delivery.

## Tests
engine/chat.unreadbox-9398.test.js (12 tests): the exact line for a permission-style dialog; a screen full of a
person's details (their echoed prompt with a numbered list and common words, display and organization names, a
client folder and a name in an option, a home path, an email) gives a line that matches a strict counts-only pattern
and contains none of its words; option numbers never printed; the later look saying lost, went or cannot say, nothing
before 20 s, both lines naming the same `at`; a screen with no options; the async path; no screen for an agent that has taken a turn or whose record cannot
say; the control that an emptied box logs nothing; the stored row keeping only the known words and only a true
enterRetried. Mutations, each turning at least one test red: no log call and no stored field; copying an option's
text; printing option numbers; no later look; the later look inverted; a record
that cannot say read as went.

## Rejected
- Screen text in board.log, filtered or redacted: five review rounds each found a leak (above).
- A list of Claude Code screen words: fired on ordinary prose, so it would mislead.
- Watching the prompt hook after EVERY placed message: a timer per message. Here it is one look, only after an
  unreadable box and only for a never-turned agent.
- Retyping on unread: could double a line that did go; slice 2 decides, from the next loss's two lines.

## Weakest premise
That the losses go through the unread branch. If the next loss's row reads confirm 'sent', the box did empty and the
cause is after it; this slice still says so, which is its point.
