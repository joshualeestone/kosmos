# pillname-11800: the Working pill must not hide the agent's name (kosmos#11800, item 1)

**Finished means:** on the agent list at its narrowest (the list pane beside a chat on an unfolded Duo, about 280 pt),
a row that shows a state pill draws the agent's whole name. Rows without a pill look as before.

## Cause (read from the code)
`AgentRow.body` lays out `[name, role] Spacer(8) status.layoutPriority(1)`, and `StatusPill`'s word is `fixedSize`.
The pill keeps its whole width, so on a narrow row the name column gives way first ("S...", "..."). Josh, build 96.

## Fix
Only on rows with a pill (`showsPill`, the same test the status view draws it by):
`ViewThatFits(in: .horizontal)` between
1. the one-line row, with the name `fixedSize` and the role's ideal width counted as zero (so only the name and the
   pill decide), and
2. the stacked row (name, role, then the pill), which the row already uses at the accessibility text sizes.

When the stacked row is used, the unread bubble moves under the role with the pill, as it already does at the
accessibility sizes. A row that switches between the one-line and stacked rows (or gains or loses its pill) changes
height without the pill's crossfade.

Rejected: shrinking the pill to its dots (loses the word the board shows); a fixed name width (wrong at every type size).

## Proof
- Debug-only reading on each row, as its accessibility value: "name unmeasured" until the probe has run; "name cut"
  when the name's line is drawn short of the whole name (a hidden copy at its ideal width, compared with the drawn
  width) OR when the name's line overlaps the status (window frames); otherwise "name whole". Changes no layout; not in
  Release. At the accessibility sizes a wrapped name reads as cut; the test reads below those sizes.
- `DuoTabsUITests.testWorkingRowKeepsTheWholeName`: Dana's chat open (two panes, list about 280 pt), Dana Working,
  at the default text size and at XXXL (largest below the accessibility sizes): "name whole" both times.
  Per-run control: Farah (idle, no pill) must read "name whole" through the same value (so "unmeasured" fails).
- Arm control: branch `pillname-11800-control` is this branch's tests and probe with the layout fix taken out, and must
  fail on Dana ("name cut"), at XXXL at least. Both arms run on hosted ios-duo (no simulator on the fleet Mac); the run
  ids go in the PR body.

## Not here
Item 2 of #11800 (an "on" mark for the open agent in two panes) is a separate change.
