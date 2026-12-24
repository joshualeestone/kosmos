# openmark-11800: mark the open agent's row in the list (kosmos#11800 item 2)

## Ask
Josh, 12-23 on build 96, iPhone Duo two-pane: "It'd be nice also if we had an on state for which agent I've tapped on."
Done when: the open agent's row is visibly marked in the list while its chat is shown beside it, and the mark moves when
another row is tapped.

## Finished looks like
In two panes the open agent's row carries a mark nobody can miss; VoiceOver reads it as selected; tapping another row
moves both; with no chat open no row is marked.

## Decided
- The mark: the row background becomes a light blue tint of the card (`Palette.openRow`, light e9eefb, dark 1f2738) with
  a 4 pt bar of `Palette.plusBlue` at the leading edge (`OpenRowMark`), fading in and out in 0.2 s. The tint alone is
  1.16:1 (light) and 1.18:1 (dark) against an ordinary row, too faint to carry the state; the bar is 6.4:1 (light) and 8.8:1 (dark) against the card and 5.5:1 / 6.8:1 against the tint beside it, over the 3:1 for
  non-text marks. Text on the tint stays over AA (primary 15.6 / 13.7, secondary 7.1 / 6.6, the asked and danger words
  5.3 or more).
- The mark follows `openAgent` (the list page's own state). In one column the tapped row is marked while the chat is
  pushed over it, which shows during a back swipe and fades out once the chat has closed, as a system list's selection
  does. After a close nothing is marked.
- `.accessibilityAddTraits(.isSelected)` on the open row's button, so VoiceOver says selected and UI tests can read it.
- Rejected: a checkmark or chevron (looks like navigation or a done state); bold name (too quiet, and the name is
  already semibold); the system selection colour (List selection needs an edit-mode style binding the list does not use).
- Weakest premise: that the blue reads as "open" beside Kosmos's blue elsewhere (built cards, Plus). If design wants
  another colour it is one pair in Palette.
- Separate from item 1 (#11803): branched from main; it touches the list's ForEach and Palette, not AgentRow.

## Proof
- The selected trait is set on the row's plain-style Button, whose label (AgentRow) is one accessibility element. That it
  reaches the element XCUITest finds is not proven anywhere in the repo for this shape: the hosted run's isSelected
  checks are the gate. If they fail, the trait moves into AgentRow (an `open:` parameter), after #11803 lands.
- The two-pane checks run in `DuoPanesUITests.testTheListIsBesideTheChatAndAFoldKeepsTheChatAndTheDraft` (ios-duo's
  iPhone-held-sideways job, regular-size stand-in), at its end, in a fresh launch (so the keyboard from its typing is
  not over the list): Dana's row is selected; Farah's is not;
  tap Farah: Farah's row becomes selected, Dana's chat is no longer the one shown, and Dana's row is not selected. Both
  directions are asserted, so a mark on every row or on none fails. No new test function, so the count is unchanged.
  (First written into DuoTabsUITests' chat test, but the hosted Duo simulator upright is one column, a 386 pt window
  with no list under an open chat: moved before any run.)
- `DuoTabsUITests.testUnfoldedListTabsInTheTrailingStrip` (one column, no chat open): no agent row (Dana, Farah, Cleo) is
  selected, after a control that the rows were found at all.
- Shots: "unfolded again" (Dana marked) and "mark moved to Farah". DuoPanes shots are design shots now
  ("design-shot-panes-<name>") and ios-duo.yml exports them on a green run too; the same two-line change is on
  pillname-11800 (#11803), identical, so the two merge cleanly.
- DuoPanesCase's shot() is shared with DuoFoldUITests, so its shots are design shots too; ui-sample.sh exports them
  when it runs DuoFold with the design shots, which is harmless.
- Not checked by any test: in an inset-grouped list the first and last rows' corners round the bar's ends.
