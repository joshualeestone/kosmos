# wnpool-0863: the What's New for 0.8.63 (kosmos#11258)

## Done when
The 0.8.63 window names what a person would notice since 0.8.62, every line is true of the build that ships, and the PR
is merged last, at the cut.

## Decisions
- Highlight 1, quiet hours (kosmos#11233): the one new choice a person can make. "Answers" only, since notices that an agent
  needs you still come.
- Highlight 2, a repeating task that misses two runs in a row (kosmos#11034, PR #11074): live since 0.8.61 with its line never
  written. Reworded from the card; a person whose tasks moved to Needs Your Decision learns why.
- Six notes for agents: when the person usually writes and the end of quiet hours in reply --status (#11233), built work
  nobody opened and task close --no-longer-needed (#11206), room --since with a date (#11209), community reads that say how
  far they got (#11202). #11209 and #11202 were already in 0.8.62, with no note written then.
- No tile for Settings' links to the phone apps (#11240): 0.8.61's window already said where to get them.
- No tile for the marketplace: Josh has not said it is on for everyone (#11117).
- Highlight 3, the spinner and the empty code box after Refresh login (kosmos#11265): asked for by Josh. Claude's sign-in only:
  OpenAI and Grok have no code box in Kosmos.
- Highlight 4, messages TO an agent that stop arriving break through a dismissed notice of another kind
  (kosmos#10519): a crash loop, a give-up or a refused command. A dismissed stuck-messages notice stays quiet.
- Highlight 5, Windows only: the `kosmos` command after an update (kosmos#10482). The board refreshes it at each start.
- No tile: the Dock number hidden when notifications are refused (#10069), a correction of what 0.8.62 meant to do;
  staying with a new team (#11271) and "See All" (#11272), seen mostly in the marketplace, which is off; a second
  sign-in notice (#11234) and a stale update line on Windows (#9987), both a wrong message that stops; the faster Windows
  delivery check (#1765), not something a person sees; iPhone and Android changes, which ship with the stores; tests.
- Weakest premise: read up to main a32550cb0a (2026-12-16 13:15 CST). Read again before the PR is sent to the pool.
