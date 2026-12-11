# restartcalm-10843: the restart line asks only for a fix, stays calm, and takes Not now for good (kosmos#10843, part b)

Josh, 2026-12-11: the line "... need a restart to get ..." makes people restart their agents for no good reason. Decided on
the card (Splinter). Part a (one note's mark) went into 0.8.59; this is for 0.8.60.

## Done means
1. A What's New item can carry the restart mark only with a sentence saying what is wrong until the restart.
2. Not now is for good for the fixes it was pressed on; only a fix from a later update may ask again.
3. The line says first that agents get the fix at their next start and that nobody has to do anything.
4. Restart all is the main button only while every named agent is known to be free; otherwise Not now is.

## Decisions
- `until` beside `restart: "agents"` in the pool ("Until then ..."). The pool tool refuses the mark without it. Rejected: a
  kind field ("new" or "fix") on 387 items. The sentence does the same and the line can show it.
- Two older marks go (0.8.06's rules note, 0.8.09's GPT-6): nothing was wrong in the running agent. 0.8.05's Windows note
  stays, with its sentence.
- Not now is stored as before (the version it was pressed on, in version-start.json), now kept over updates and compared
  with each fix's version, and with the titles it was about: an unstamped note is filed under each later build. A Not now pressed on an older Kosmos counts by its version only; it kept no titles, so an unstamped note can ask
  once more.
- "Known to be free" is the agent's own pill reading Idle or Not started yet, with nothing unsent in its box. No card, an old
  reading, or an unread state is not free. The line looks again at every board poll.
- `kosmos whats-new` no longer tells an agent "Restart your agents for this": it says the fix comes at the next start.

## Weakest point
A person who pressed Not now never hears of that fix again. The fix still arrives at each agent's next start.
A Kosmos older than this one forgets the Not now if somebody goes back to it and updates again.

## Not here
"Restart each one when it is free" (point 5 on the card) is its own piece.
