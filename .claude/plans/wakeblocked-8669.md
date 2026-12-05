# wakeblocked-8669: a task wake reaches a holder blocked by its own report (kosmos#8669 follow-up)

Finished looks like: a met task wake is typed to its holder when the holder's card reads blocked by the agent's own
`kosmos report blocked` and its screen is at the prompt, once, with the same settle and one-line-a-minute gates as an
idle holder; every other non-idle card still holds it.

Measured on a real board (0.8.47, card comment 7439048778): PR #10001 merged 11:22:57Z, the task woke at 05:23 CST,
and the holder (blocked on another task since 04:52) was never told: `taskwake.sweep` asked `assigner.idleCard`, which
needs state idle.

## Call
- status.reconcileReport: a blocked report with by 'agent', not the usage-limit report, not the Muse refusal, over a
  scraped IDLE screen, carries `blockedAtPrompt: true`; the row copies it to the card.
- taskwake.tellableCard: idleCard, or blocked + blockedAtPrompt + ours + not a remembered screen + not switched off.
  Used for the seen map (settle) and the per-holder test.

## Rejected
- Widening `screenState` to every blocked card: chat.limitReleased reads blocked + screenState idle as a usage limit's
  release, and `limitable` does not ask for a limit report, so a plain blocked card would release limit holds.
- Telling at any state: a working agent would get a line typed into its turn.
- Telling needs_you holders: that agent waits on the person, and a line would bury the question.

## Weakest part
`blockedAtPrompt` rests on one screen reading (scraped IDLE). The settle gate (50 s of sightings, gaps under 90 s)
is what keeps a between-tools pause from counting; it is the same evidence the idle tell already trusts.

## Not covered
- duepasttell and the repeat-end tell copy the same gates and still ask for an idle card, so a holder blocked by its
  own report gets a woken task's tell but not a due-passed or repeat-end one. Deliberate for this change: those tells
  are about a task's date, not about an event the agent said it was waiting for; widening them is its own change.
- The Prompter and the Assigner are unchanged: a blocked agent is not handed new work.
