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
- Round 1 (sonnet, blind): no BLOCKER. W1 the static star moved the #8705 burst's sparks to the name cell: star is now
  position: relative. W2 the star was 22px: back to 26px, plus a ::after touch area (::before is the burst). W3 the
  check could pass with done-when 8 broken: it now measures every unfilled star against its own row (wash over ground)
  in light and dark and requires 3:1, and hovers a star and requires full ink. Mutants: light at 40% (2 red, ratio
  1.8), dark at 40% (2 red), no hover rule (4 red). NIT 1 comment numbers aligned; NIT 2 margin-inline; NIT 3 (dot
  color in dark) left for the design reviewer.
- 12-05 12:55 Josh asked for flat rows (edge to edge, no rounding, no gaps). Rounded since f19928ce65 (11-09, #8303).
  Shots of both sets plus an 11-09 BEFORE are in the folder. Decided FLAT (Splinter 15:11, on Josh's 12:55 words; commit
  b0e3b97e1f, rounded is one revert of it).
- Round 2 (opus, blind, whole branch): no BLOCKER. W1 a "99+" bubble covered the dots by 3px: the bubble room is 40px
  and the check's working row carries 150 unread. W2 the star's touch area took clicks on the role line and 10px into
  the row above: inset -4px all round, and a hit test pins both. W3 two "dimmed" assertions compared one color written
  two ways (rgb() vs color(srgb)) and could not fail: colors are parsed to numbers, and the star must be at most 0.8 of
  its name's contrast. W4 the contrast check skipped the working pulse and the new look: it composites the pulse at its
  10% peak and runs both looks. N3 focus-visible is checked as well as hover. N1 (bubble height) left for the design
  reviewer; N2 (needs-you while working shows no dots) is in scope as written ("only while working"); N4 noted.
  Check: 230 passing. Mutants: bubble room 30px (4 red), touch area -12px (4), star at full ink light (8) and dark (8),
  dark at 58% (4), hover only (4).
- Round 3 (sonnet, blind, whole branch): no BLOCKER. W1 the touch area still covered the role line's top 3px and the hit
  test sampled only its middle: the area no longer reaches down (inset -4px -4px 0); the test samples the role line's
  top edge and requires the area to reach 3px above the star. W2 the folded column had no check with a working row:
  folded hides .lwork, and a check requires no dots and a 1px name with no bubble room (the folded rule already wins
  that padding by source order once the room is keyed on :has(> .dmbadge); a separate rule was redundant and removed).
  W3 the dots restart when a row repaints for a real change (a poll with no change does not rebuild, already checked):
  left for the design reviewer, the same as any row change today. NIT 1 the bubble room is keyed on a bubble being
  there (the open agent has none). NIT 2 the gold fill is pinned to --gold-bright. NIT 3 noted.
  Check: 242 passing. Mutants: touch area 4px down (4 red), no touch area (4), folded dots shown (4), gold changed (4).
- Round 4 (opus, blind, whole branch): B1 on a stopped row the name is at 50% (#6719) and the unfilled star was not, so
  it read brighter than its own name, Josh's "bright silver"; the check missed it by comparing to the name at full ink.
  DECIDED: on a stopped row the unfilled star is drawn exactly like the name (the same ink at 50%). Rejected: dimming it
  below the name, which breaks the card's 3:1 floor (the faded name itself is about 3.2:1). It holds 3:1 everywhere
  measured (lowest 3.14:1, new look light, a stopped row with the gray wash); hover and focus bring it to full.
  Weakest premise: 3.14 is a thin margin over 3:1 on a stopped row. W1 the wash pattern never matched (whole gradient
  taken as one token): it reads the first stop, and a working row must have a wash counted. W2 the dots were under
  3:1 in dark (2.92 classic, 2.34 new at the peak): My Agents takes #30d158 in dark (the new look's measured dot green)
  and a check holds the dots at 3:1. W3 shots retaken at HEAD. N2 prefers-contrast: more gets plain muted ink. N3 a
  plain running row (neither working nor stopped) is measured; every row is unstarred while measuring. N1 (Tab reaches
  the name before the star, which sits left of it) left for the design reviewer: moving the star first in the shared
  row builder changes the board list's tab order too. N4 not taken: the shot board is a fresh throwaway each run.
  Check: 250 passing. Mutants: stopped star undimmed (6 red), at 30% (8), dark dots old green (4), working wash at 45%
  (12), stopped hover stays at half (8).
- Round 5 (sonnet, blind, whole branch): no BLOCKER. W1 hover and focus were checked only on a stopped row, which
  restores full ink through a different rule, so deleting the running row's hover rule left the check green (probe):
  both are now checked on a stopped row and on a running, unstarred row. NIT 1 under prefers-contrast: more a stopped
  row's star is full ink, deliberately (being seen wins there); the comment says so. NIT 2 a check compares the manual
  theme's star and dot colors with the system setting's, both ways. NIT 3 (coarse-pointer target, same as main) noted.
  Check: 270 passing. Mutants: no running-row hover rule (8 red), manual dark star drifts (2), manual dark dot drifts (2).
- Round 6 (opus, blind, whole branch): no BLOCKER, no WARNING. CONVERGED. It confirmed the shots at d3935eb0df show
  what HEAD draws (the later commit changed a comment, the check and the plan). NIT 1 the CSS comment's lowest ratio is
  3.14, as measured: fixed. NIT 2 the shot screen's comment said four agents working, three are: fixed. NIT 3 a
  needs-you row's red wash is not in the measurement: it passes today (3.58 to 3.76:1 by the reviewer's probe); left.
  NIT 4 the dark dots in My Agents are brighter than the Working pill's dots beside them: for the design reviewer.
- Flat is in index.html (b0e3b97e1f): the list loses its side padding, rows are square with 16px sides, and a 1px
  --k-rule hairline separates adjacent rows (Josh: "weren't supposed to all be touching"). Mona: yes, as shot; in light
  the hairline between two working rows nearly vanishes into the green, accepted. Fresh shots taken; round 7 below.

#### Iteration 7: Round 7 (Opus, blind, whole branch, after the flat commit)
- [WARNING] Dark .lrow:hover and .lrow.attn (shared rules, specificity 0,4,0) recoloured one row's top divider only. Fixed: a (0,5,0) rule keeps the divider on hover, attn, working and current rows; it sets the whole top border, so the consolidated layout's `.lrow.attn { border: 0 }` cannot drop it either.
- [WARNING] The working pulse reaches 1px past a row; with the list's side padding gone, an always-shown scrollbar would appear sideways. Fixed: overflow-x: hidden on the list.
- [NIT] The plan still said the CSS waited for a pick. Fixed (this section).
- [NIT] No browser check pins the flat rows. Not added: a browser check needs its own gated run, and the shots plus Mona's review cover it now; recorded here as the open gap.
- [NIT] Header 12px against rows 16px. Fixed: the header uses 16px.
- [NIT] The open agent's outline meets the column border and the divider (2px edges). Accepted, as shot and reviewed.
- [NIT] The unread bubble sat 4px from the edge. Moved to 8px.
- [NIT] Dark: the open agent's fill is darker than other working rows (earlier commit). Accepted; it marks the open agent.

#### Iteration 8: Round 8 (Sonnet, blind, whole branch)
- [WARNING x2] (reasoned) The consolidated layout's shared .lrow rules outrank the flat rows and move the star. REJECTED, measured: `body.consolidated` is set only when the tab is agents or projects (index.html, the `cons` line in the tab switch), and My Agents shows only on tab detail (paintMyAgents), so the two never coexist. A consolidated-stubbed shot with and without restated rules was pixel-identical. The rules and the test screen added for it were reverted.
- [NIT] A hidden first row would leave a divider on top. No display:none path exists in My Agents (the reviewer found none). Accepted as is.
- Verified by the reviewer: the round 7 divider rule wins against every shared border rule; overflow-x: hidden clips nothing visible; the header fits the folded column.
- Converged: no live BLOCKER or WARNING. Eight rounds, the limit.
