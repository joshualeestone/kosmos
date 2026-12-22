# duotop-11677: on the unfolded Duo, sort and + stay in the top bar

Card: kosmos#11677. Branch duotop-11677, stacked on duotabs-11677 (PR #11714: the Duo CI check this builds on).

## The ruling

Josh, 2026-12-22 10:52, on the 27.2 single-pane picture: "Let's keep the Add New button and the Sorting button over on the
right-hand side of picking the computer that you're on and the top bar on the left". Splinter's reading, built to: in the
Duo's single-pane view the sort and + buttons stay in the page's top bar at its right end, across from the K mark and the
computer picker on its left; they do not go into the pill under the clock. The tab pill stays in the right-hand strip.

## The cause

Built with Xcode 27.2, the system moves a bar's `.navigationBarTrailing` items into the trailing strip under the clock when
the tabs stand there (seen in the 27.2 single-pane shot, 12-22). Agents, Projects and Tasks all put their trailing buttons
that way (`ToolbarItemGroup(placement: .navigationBarTrailing)`).

## Steps

1. Probe, on the hosted Duo (no simulator may boot on this computer): six placements for sort and + on Agents, one CI run,
   a picture and the frames of each. Probe branch duotabs-11677-probe, never merged.
2. Put the placement that keeps them at the bar's right end into one shared piece (beside KosmosBarLeading), and use it on
   Agents, Projects and Tasks, so the three bars cannot drift apart.
3. On a phone and in two panes nothing moves: the shared piece must give the same layout there as today.
4. The Duo check (DuoTabsUITests) asserts it: on the 27.2 arm, Add agent and the sort button sit inside the navigation bar's
   frame, right of the computer picker; on the 27.0 arm (the control) the same holds, as it already does today.
5. Shots from a 27.2 run: single pane, and two panes as the control, light and dark, as design shots on the card.

## What the probes showed (hosted Duo, Xcode 27.2, single pane)

- Run 51115609440 (probe 1, six placements on Agents): only `.principal` kept sort and + in the bar.
- Run 51118423528 (probe 2): `.navigationBarLeading` with no spacer moves them into the strip as well (x 402, y 180 and
  232, under a bar ending at y 82); `.principal` keeps them in the bar (y 33). The page sees a compact width and a
  regular height, a page of 382 by 562 in a window of 466 by 678: the strip takes 84 points of width from the page.

## What was built

`KosmosBarHeading` (AgentsView.swift, beside KosmosBarLeading): when the tabs stand in the strip, the buttons go in one
principal item in the heading's place (the strip already names the open tab); otherwise the heading and a trailing
group, exactly as before. `TabStripReader` decides it: a compact width, a regular height, and a page more than 40 points
narrower than its own window (review round 1). A phone upright has a page the window's width, a phone sideways has a
compact height, and two panes are a regular width. Agents, Projects and Tasks all use it.

Call made: the heading gives way on the Duo's single pane. Rejected: keeping the heading and drawing the buttons in the
page at the bar's height (no toolbar tap targets or glass). In a principal item the two buttons share one toolbar item,
where kosmos#7266 gave each its own; each is given a 44-point target itself (kosmosBarTarget, only in that item, review
round 3).

## Weakest premise

That a toolbar placement exists which 27.2 leaves in the bar. If none does, the fallback is drawing the two buttons in the
page itself at the bar's height, which loses the toolbar's own tap targets and glass; that would go to Mona Lisa first.

## Not in scope

The chat's and the room's own trailing button (ChatView, RoomView), and Files' sort: the ruling names the Add and Sort pair
on the lists. The Duo held sideways: the hosted Duo simulator does not rotate (an ordinary iPhone held sideways is checked;
see below).

## Review round 1 (opus)

- The strip test now also needs a regular height. A phone held sideways is a compact width too, and its safe area
  narrows the page by more than 40 points, so without it an ordinary phone in landscape would have lost its heading.
  The hosted Duo simulator does not rotate (an ordinary iPhone does: see the phone arm below); it rests on the size classes (the Duo's single pane
  measured compact width and regular height, a phone in landscape is a compact height).
- The window is this view's own (a small UIKit probe), not the key window: an iPad can show two Kosmos windows.
- In strip mode the screen's heading stays, behind the buttons, so VoiceOver still hears the screen's name (kosmos#7343).
- The UI test checks the buttons are right of the computer picker, and checks the Projects screen's Add project too.
- Not changed: the first frame. tabStrip is known only after a layout, so on the Duo the first frame may lay the buttons
  out the old way and the next one moves them. Not measured (the test waits before it looks); a seed before layout
  would need the window, which is not known yet either.

## A phone held sideways, as a CI arm (Splinter 12-22 14:48)

ios-duo.yml runs a third arm: the app built with Xcode 27.2 on an ordinary iPhone simulator (a Pro if the image has one),
held sideways, running only testPhoneSidewaysKeepsTheBar. It asserts the window really turned (wider than tall, so the
arm fails if the simulator does not rotate), the strip layout is absent (its capsule carries the identifier
kosmos-bar-strip), the Agents heading is there, and Add agent is at the bar's trailing end. Its mutation (the regular-height
check removed) runs once on a throwaway branch and must fail.

## Review round 2 (sonnet)

- The capsule is at least 44 high, not exactly 44, so a larger type size grows it.
- Plain glass, not interactive glass, around the buttons: its own touch response could compete with theirs.
- The test waits up to 5 s for each button to settle in the bar before it asserts, and opens Tasks too when its tab shows.
- Not changed: an empty capsule when Tasks has neither a picker nor a new-task button. The screen always passes newTask
  (TasksView.swift:48), so that happens only in a preview.

## Review round 3 (opus)

- Each button in the Duo's one item gets a 44-point tap target (an environment flag set only there, so the bar elsewhere
  is unchanged); the capsule's padding and spacing shrink so it keeps about the same size as in the approved shots.
- The heading is given sort priority in strip mode, meant to make VoiceOver read it first. Not verified: it sits in the
  capsule's background, not beside the buttons, so it may not reorder them; only VoiceOver on a Duo can show it.
- The phone test's heading check guards against the heading being removed; the strip's absence and the position of Add
  agent are what tell the layouts apart. The workflow's messages name the arm, and the phone pick takes the newest Pro.

## Review round 4 (sonnet)

- The bar's frame is read again inside the settle wait, not once before it (a tab switch can leave the old page's bar).
- The phone pick is an allow-list ("iPhone <n>" or "iPhone <n> Pro"), sorted by number, so a new model family cannot be
  taken by accident.
- Known limit, not built: the buttons are the bar's centred principal item. With a very long computer name or the
  largest type sizes the picker and the capsule share a 466-point bar and the system may shorten the picker's name.
  No sample computer has a long name; a person on a real Duo would see it first.
- Not changed: when the Tasks tab is absent its bar is not checked, and the run says so in a UI-NOTE line.

## Review round 5 (opus)

- The 44-point target sits inside each menu's label (sort, the Tasks filter), as it does inside each + button's label:
  outside a Menu it grows the frame without growing what can be tapped.
- TabStripReader is handed the new size class from each onChange, not the captured one: on iOS 16 the closure that runs
  can belong to the view from before the change (the trap TasksView already notes), and a stale regular height on a
  phone just turned sideways would bring back the round 1 bug.
- The Duo arms now assert the strip layout's identifier both ways (present on 27.2, absent on 27.0), so the phone arm's
  absence check is known to be able to see it.
- ios-duo.yml also starts on a change to ProjectsView.swift or TasksView.swift, whose bars it now checks.

## Review round 6 (sonnet)

- TabStripReader keeps both size classes in state, set on appear and by each onChange, and every path reads them from
  there, so a width change in the same pass as a rotation cannot hand it a captured old class.
- The pre-iOS 26 branch is commented as the compile-time fallback it is.
- The return tap to Agents is guarded like the other tab taps.
- Not changed: the fixed sleeps after tab taps and the rotation. inBar's own settle wait covers the bar checks.

## Review round 7 (opus)

- The test finds each tab the way its tab helper does (not a navigation bar's button, the rightmost of that name), so a
  page's own button with a tab's name is never tapped.
- The Projects and Tasks bar checks run last, after the list checks, so those read the list as launched. Projects' sort
  is checked as well as its +.
- Kept, as a call: the phone arm stays its own job and pays for a second 27.2 build, so its failure is its own red line
  and its own shots. Folding it into the 27.2 Duo job would save that build; it is reversible if hosted minutes press.
- Whether the sample launch earns the Tasks tab was not known when this was written. Probe run 51170118115 showed it
  does: the Tasks bar was checked ("New task" in the bar). The run still prints a UI-NOTE line if Tasks is absent.

## Review round 8 (sonnet): the last round under the usage rule (at most 8 rounds unless a BLOCKER is open)

No BLOCKER. Deferred, not fixed, so that nothing unreviewed lands after the last round:
- inBar reads the computer picker and the phone test reads Add agent without a wait, after fixed sleeps (2 s after
  launch or a tab tap, 3 s after the turn). A slow hosted runner could fail either spuriously (a false red); if one
  does, the wait goes in with its own review round. A green run cannot show the race is absent, only a red can show
  it is there. The phone test's strip-absence check has no wait either, which is the false-green direction: it could
  pass before the bar has redrawn. That is unlikely to matter, since the bug it guards leaves the strip showing for
  good, not for a moment.
- The long-name and large-type limit (already recorded in round 4) has no CI arm.
- The VoiceOver order note above.

## After the cap

- A fresh Opus reviewer approved the change made after round 8 and the three deferrals (verdict on PR #11734). Its two
  wording corrections are made above.
- Rebased onto main at 3f9393efd0 together with #11714's commits, so one CI run covers both and #11714 closes as
  included (Splinter and Baron, 12-22 16:53). The branch's own changes are unchanged by the rebase (identical patch-id).
- A fresh Sonnet reviewer read the rebased, combined branch against current main: no BLOCKER, and it merges cleanly
  with main's recent iOS work (ui-sample.sh, the agent-mute changes). Left as follow-ups, not changed now so the iOS
  tree under test stays the one CI is running:
  - The code comment says the heading stays for VoiceOver; that is intended, not verified (see round 3). It should be
    softened the next time AgentsView.swift is touched.
  - An iPad in Slide Over or Split View is a compact width and a regular height. It takes the strip layout only if its
    page is narrower than its own window by 40 points, which nothing tested shows; no hosted arm covers it.
  - The side arm's asserted mark is a print inside `if let edge`. Safe today, since an empty list fails first, but a
    dedicated unconditional mark line would be sturdier.
  - ios-duo.yml's paths list leaves out some files the check reads (ChatList.swift, PaneWidth.swift); its header says
    a break elsewhere is seen on the next ready PR touching a listed path.
