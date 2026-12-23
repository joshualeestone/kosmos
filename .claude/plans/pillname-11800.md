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

Rejected: shrinking the pill to its dots (loses the word the board shows); a fixed name width (wrong at every type size).

## Proof
- Debug-only `NameCutProbe` on the name: a hidden copy at its ideal width compared with the drawn width, reported as
  the row's accessibility value ("name cut" / "name whole"). Changes no layout; not in Release.
- `DuoTabsUITests.testWorkingRowKeepsTheWholeName`: Dana's chat open (two panes), Dana Working: "name whole".
  Per-run control: Farah (idle, no pill) must report through the same value.
- Arm control: the first commit carries the probe and test WITHOUT the fix, and must fail on Dana ("name cut").
  The second commit adds the fix and must pass. Both on hosted ios-duo (no simulator on the fleet Mac).

## Not here
Item 2 of #11800 (an "on" mark for the open agent in two panes) is a separate change.
