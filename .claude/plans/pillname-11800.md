# pillname-11800: the Working pill must not hide the agent's name (kosmos#11800, item 1)

**Finished means:** on the agent list at its narrowest (the list pane beside a chat on an unfolded Duo, about 280 pt),
a row that shows a state pill draws the agent's whole name. Rows without a pill look as before.

## Cause (read from the code)
`AgentRow.body` lays out `[name, role] Spacer(8) status.layoutPriority(1)`, and `StatusPill`'s word is `fixedSize`.
The pill keeps its whole width, so on a narrow row the name column gives way first ("S...", "..."). Josh, build 96.

## Fix
`ViewThatFits(in: .horizontal)`, for every row (with a pill or not), between
1. the one-line row, the role's ideal width counted as zero; with a pill the name is `fixedSize` (its whole width
   counts), without one the name's ideal width is counted as zero too, so that arm always fits and the name truncates
   beside an unread count as before (the same 32 pt gap: 12 + Spacer(minLength: 8) + 12); and
2. the stacked row (name, role, then the status), which the row already uses at the accessibility text sizes.
One ViewThatFits for every row keeps the status view in place when the pill comes or goes on a row that stays on one
line, so the pill's crossfade still plays there.

When the stacked row is used, the unread bubble moves under the role with the pill, as it already does at the
accessibility sizes. A row that switches between the one-line and stacked rows changes height without the pill's
crossfade.

Rejected: shrinking the pill to its dots (loses the word the board shows); a fixed name width (wrong at every type size).

## Proof
- Debug-only reading on each row, as its accessibility value: "name unmeasured" until the probe has run; "name cut"
  when the name's line is drawn short of the whole name (a hidden copy at its ideal width, compared with the drawn
  width) OR when the name's line overlaps the status (frames within the row); otherwise "name whole". Each arm keeps
  its own readings and only an arm on screen counts (its onAppear/onDisappear); a pill row stays unmeasured until the
  status has been measured. Changes no layout; not in
  Release. At the accessibility sizes a wrapped name reads as cut; the test reads below those sizes.
- `DuoPanesUITests.testAWorkingRowKeepsTheWholeName` (ios-duo's iPhone-held-sideways job, with the regular-size
  stand-in): Dana's chat open beside the list (TwoPanes: 280 to 360 pt), Dana Working. It was first written into
  DuoTabsUITests, but the hosted Duo simulator upright is one column (a 386 pt window, run 51437286640: "first row
  absent" with a chat open), so the list is not there to read; moved before any run. DuoPanes' count goes 9 to 10;
  DuoTabs stays at 2. Each row is dragged into view first (the sideways window is short).
  Default text and XXXL (largest below the accessibility sizes): Dana and Farah (idle, no pill, the per-run control)
  read "name whole". With KOSMOS_SAMPLE_LONGNAMES (Debug sample only): Dana's long name puts her row in the stacked
  layout, and Farah's very long name, with no pill, reads "name cut, one line" (the reading can say cut, and rows
  without a pill still truncate). The reading names the layout on screen.
- Arm control: one commit on this branch puts main's AgentRow layout back (the probe, the sample and the test kept),
  is pushed for one ios-duo run, then reverted. It must fail on Dana with a reading of "name cut" in some run. The
  long-names run is the one sure to separate the arms (main's layout has no stacked arm, so Dana Montgomery beside
  her pill reads "name cut, one line"); the default and XXXL runs may pass on main's layout, since "Dana" is short
  (weakest premise: build 96's "S..." came from longer names than the sample's). A red job for any other reason does
  not count. Both arms run on hosted ios-duo (no simulator on the
  fleet Mac); the run ids go in the PR body.

## Also decided
- A stale list shows the grey pill on every row, so every long-named row stacks while stale and goes back to one line
  on reconnect. That keeps every name whole, which is the point; the height change is the cost. Reversible in a commit
  if design prefers truncation while stale.

- The Today screen uses AgentRow too, so its rows stack a long name beside a pill the same way.
- The long sample name is "Dana Montgomery": too long to share a line with the pill (about 60 pt beside it in a 280 to
  360 pt pane), short enough to fit whole when stacked; a longer one ("-Hale") left almost no margin stacked.
- The DuoPanes shots are design shots now ("design-shot-panes-<name>") and ios-duo.yml exports them on a green run too,
  so the PR has the pictures; the same two-line change is on openmark-11800 (#11800 item 2), identical, so they merge.

## Not here
Item 2 of #11800 (an "on" mark for the open agent in two panes) is a separate change.
