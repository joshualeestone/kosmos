# replysent-9810: an agent's answer that never reached its person

Card: kosmos#9810 (feedback report, routed by Splinter 12-03 11:31). Owner: Ice Cream Kitty.

The report: an agent wrote its answers in its session and never ran `kosmos reply`, so the person saw nothing, and
nothing told the agent. Measured on main before building (comment on the card):
1. No way for an agent to ask whether its reply reached the person (`kosmos msg --status` is agent-to-agent only).
2. The "nothing has reached them yet" reminder (#3226) fires on first contact only, so it never fires for an agent with
   history.
3. The Prompter's idle nudge and that reminder are independent, so one stall can bring two messages.
4. `kosmos task hold --for-you` exists, and the idle nudge does not name it.

## Piece 1: a reminder for a later message (engine/firstreply-nudge.js sweepLater)
An idle agent whose person's placed message is newer than its last reply gets a one-line reminder: the first line of the
oldest waiting message (plainWords, 160), its age, kosmos reply, kosmos inbox --unanswered, kosmos reply --status.
Schedule: 10 minutes after the newest waiting message, then 1 hour, 4 hours and a day after the previous reminder, then
no more (LATER_MAX 4; a new message starts again); it stops once a reply is newer. A waiting set whose newest message is
over two days old starts nothing. The book is kept under the data root so an update repeats nothing. "Owes" is
personOwes (chat.dmOwes over the person's own words), the same rule kosmos reply --status reads. Own book, own brake
AGENT_WORKFORCE_OWED_REPLY_NUDGE_OFF=1; the first-reply brake stops both. Skips: not idle, remembered, paused, a declared
reply channel, a menu answer, a message that never reached the pane. A try that reaches nothing retries in 5 minutes;
after MAX_TRIES the slot counts.

Decided: a separate sweep beside the first-contact one, not a change to it. Rejected: widening firstContact, whose
one-time contract and tests (#3226) are about first contact. Weakest premise: idle is the right gate; a working agent
mid-task is not reminded until it stops.

## Piece 2: kosmos reply --status (GET /api/inbox?status=1, both CLIs)
Reads chat.dmOwes (the page's "Nothing back yet." rule) and dm-seen. "Not sent" names the waiting message's time and how
to send; "Sent" names when, and whether the person opened the conversation after it. "Opened" is all Kosmos knows.
Decided: on /api/inbox (same caller resolution, own thread only), not a new route. --status with anything else is
refused before any request.

## Piece 3: one message per stall
The Prompter's idle nudge appends the owed-reply line when the agent owes one, and a delivery that may have reached the
pane spends the reminder's slot (shared book OWED_REPLY_BOOK in server.js). Stated limit: a reminder sent shortly before
the nudge is still followed by the nudge, which is about the task.

## Piece 4: the idle nudge names --for-you
"and to park this task on them until they answer: kosmos task hold <p> <n> --for-you --because '<what you need from
them>'", only with a project id the CLIs take.

## Tests
engine/firstreply-later-9810, server.reply-status-9810, cli.reply-status-9810, engine/agentnudge-foryou-9810,
engine/agentnudge-owed-9810; the reply --help pin in tools.windows-kosmos-cli-reply-file-6726 gains the --status line.
Piece 3's slot spend is mutation-proven (removing it fails 2 of 3).
