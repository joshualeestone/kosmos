# listgap-11836: the list pane's rows lose the window's far-side safe area (iPhone Duo, two panes, sideways)

Card: kosmos#11836 (item 1 of #9002). Josh 12-24 16:48 on build 97, Duo unfolded and sideways: "We still have this gap between the list of agents/projects and the conversation pane".

## Finished looks like (Josh's spec, 12-24 16:53, relayed by Splinter)
- Unfolded, two panes: the agent list's and the project list's rows fill their pane, with a right margin matching the left (16 pt). "the list view here should be as wide as this content area, plus a matching margin that we have on the left would be on the right".
- Folded, one column: the list still keeps room for the camera. "I understand that we need to reserve room for that".
- Seen on the phone: a layout report from a build with this change shows the rows (its `scroll1 cell` lines) ending about 16 pt short of the divider, and Josh agrees by eye. The page's safe right and its new `extra` value are read only to tell which path the inset took: if the modifier on the list content is the one that works, the rows move and the page can still read 84.
- The list's navigation bar (sort and +) read a right margin of 84 too, and neither modifier is expected to move it. It is read in the same report; if it is still 84, that is a follow-up card, filed then, not this one done. No simulator here can show it, so the Duo checks below are guards (expected to pass without the fix as well), not proof.

## What is known (two layout reports, builds 96 and 97, 12-24 16:45 and 16:46)
- Window 951 x 669, safe inset right 84, left 0; size classes regular by regular, so two panes.
- The tab controller and its SwiftUI host: 951 wide, safe right 84. The list's NavigationView: 346.7 wide at x 0, safe right 0, no extra inset. The page inside it: safe right 84 (margins right 100), its bar's margins right 84. The collection takes its margins from that, so rows are 230 wide: 16 left, 100 right.
- So the window's trailing inset reaches the list's page, past a NavigationView that itself reads 0. How it gets there is inferred, not measured: the report records `extra` only for the nav and its parents, never for the page, so an extra inset set on the page itself is still possible.
- The simulators here cannot show it: the hosted Duo does not turn (DuoTabsUITests' header), and the sideways iPhone stand-in (KOSMOS_SAMPLE_REGULAR) has camera insets on both sides yet its list page takes none on the right (round-1 review, and its two-pane shots show rows reaching the divider). Turning the stand-in landscapeRight was tried and dropped: its insets are the same either way round, so it measured nothing new.

## The fix
`ListAndOpen` (TwoPanes.swift): `.ignoresSafeArea(.container, edges: .trailing)` on the list pane's NavigationView and on the list content inside it (round-2 review: the pane's NavigationView already reads 0, so the modifier outside it may change nothing; the one inside meets the page's 84 pt boundary). Which one takes effect is not known until the phone reports. The pane never reaches the window's trailing edge, so it has none to keep. In a right-to-left language the list pane is on the right and its trailing edge is still the divider. One column is a different branch of the body and keeps every inset.

## Checks (DuoPanesUITests, stand-in sideways)
- `testTheAgentListFillsItsPaneAndKeepsClearOfTheCameraFolded`: beside the chat, the list's top row ends 8 to 28 pt short of the pane's right edge and no more than 30 pt short of the open page's left edge (its navigation bar, more than 100 pt right of the list as a control), the pane under 0.6 of the window as a control; folded and back to the list, at least 40 pt kept on the right (the list the whole width as a control), so a fix that dropped the inset in one column too goes red.
- `testTheProjectListFillsItsPane`: the same two bounds beside the sample room.
These guard the layout around the fix. None has run yet (the hosted run in step 3 is the first); the stand-in is expected to pass them with or without the fix, so a green run is not proof of it. What proves the fix is the next layout report from the phone (LayoutProbe): the rows about 16 pt short of the divider. The page's own readings only say which path the inset took.

## Steps
1. Worktree listgap-11836 off main. Done.
2. Fix and checks above; ios-duo count 11 to 13 (main's #11826 added an eleventh; this branch adds two). Done.
3. Review loop, validation, PR (Addresses #11836), ui-ready from Baron, hosted run green.
4. Done in this branch: LayoutProbe's page line now records the page's own extra inset, so the next report says whether the inset is set on the page or handed down.
5. After it ships in an iPhone build: read the phone's next layout report: the rows' right margin decides it; page safe right and page extra say which path; the bar's right margin, if still 84, becomes its own card. If the rows are right, one of the two modifiers is probably idle: drop one at a time in a follow-up and read a report after each. The report comes from the Agents list only; the Projects and Tasks lists (Tasks also uses ListAndOpen) are left to Josh's eye. Close #11836 only on that report and Josh's eye.

## Rejected
- A Debug sample faking the inset with additionalSafeAreaInsets: it would test a path we chose, and the report has not yet said which path the phone takes (see step 4).
- Comparing left and right margins on the stand-in: its left margin carries its own camera inset, so the comparison fails with or without the bug.

## Weakest premise
That the 84 reaches the page through SwiftUI's safe area, which ignoresSafeArea stops. Plain UIKit inheritance is ruled out by the report (a child's inherited inset is its overlap with the parent's, and the parent NavigationView reads 0), which leaves two candidates: an extra inset set on the page itself, or the SwiftUI hosting view setting the page's safe area. Even in the second case, ignoresSafeArea changes SwiftUI's layout and may not change the UIKit margins the list's cells take (round-7 review), so the first report may well still read 100. A UIKit fallback (the page's own trailing inset cancelled, or the collection's margins no longer taken from the safe area) is deliberately not shipped blind in the same build: no simulator here can exercise it, and it could disturb one column. The report's page `extra` says which path to aim it at. If the next report's rows still end about 100 pt short, its page `extra` value says where the inset comes from, and the next step is to zero it at the UIKit level. A page still reading 84 with the rows at 16 is a working fix.
