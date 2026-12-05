# agentrow-10115: My Agents rows are picture, star, name, working dots, unread bubble; the unfilled star dimmed (kosmos#10115)

## Problem (Josh 12-05 12:48 and 12:50, from a screenshot of My Agents)
- A working agent showed only as a row and picture ring fading gray to green, hard to see on light shades.
- The star floated mid-row, in a gap kept for the unread bubble.
- The unfilled star read as "a bright silver outline star", not as unselected.

## Decision
- In the My Agents column only: star (in the flow, order -1), name, the `.act` working dots (only while working), then
  the unread bubble at the far right. The 70 px reserved gap is gone; a row with a bubble keeps 30 px for it. Only the
  name shortens: the star and the dots are flex: none.
- The dots are a new `.lwork` span the shared row builder adds only for a working row; CSS hides it everywhere but My
  Agents, so the board's own list is unchanged. aria-hidden: `.lstate` already says the state.
- The unfilled star takes `--star-off`, a mix of the muted ink and the page ground: light 74%, dark 66%. Measured from
  the design shots against each row: light 3.4:1 on the deepest green of a working row (66% was 2.7:1, so light was
  raised), 4.0:1 otherwise; dark 3.1:1 and 3.4:1. Hover and keyboard focus bring back full ink. Gold unchanged.
- The star's place (left of the name) is Splinter's call on the card from Josh's own words.

## Rejected
- Dots in the board's own list too: the card is about My Agents.
- The iPhone app's native agents list (AgentsView.swift): a separate list, not in this slice; the card says so.
- A fixed hex for the dimmed star: a mix follows each look's ink and ground.

## Weakest premise
That the column's ground is --k-bg under every look; the dark margin is thin (3.1:1 on a working row).

## Proof
- render-my-agents-8303.js: 190 checks (154 before). New: order star < name < dots < bubble with no overlap; a long
  name shortens and the dots and bubble stay inside the row; dots are `.act` with three dots, aria-hidden; CONTROL a
  row not working has no dots; the unfilled star resolves to --star-off; gold is unchanged; dots hidden in the board
  list. The old "clear of the star" assertion now pins the star left of the name.
- Mutants: no bubble room (4 red), star back on the right (8), dots in every list (4), star not dimmed (4), dots that
  shrink (8).
- Design shots: ~/work/design-shots/kosmos-10115/ (myagents-row-10115 desktop light and dark; nl-agents-list as the
  phone and board control).

## Review rounds
