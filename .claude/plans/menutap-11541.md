# menutap-11541: a tap on a bar menu item that the menu ignores (kosmos#11541)

## What was measured

PR #11515's iOS run 50455853910, attempt 1: `AttachMenuUITests.testThePlusFromSearchTakesItsKeyboardDown` failed in both
iterations ("CONTROL: search brought no keyboard up"). The re-run passed, and the test passes on main.

The result bundle's screen recordings show the cause. The "..." menu is open, and "Search this chat" is tapped at the centre
of its frame about 3 s after the menu opened, with no interrupting element. The menu is still open, unchanged, 0.5, 2 and 8 s
later. The app never received the action, so the search row never opened. The first iteration is the same.

Run 50220654112 has the same shape: `TitleMenuUITests.testTheRoomBarIsOneMenu` tapped "Project info" in the room's
"..." menu and the page never opened.

## Change

- `BarMenu.tapItem(_:named:)` (ios/KosmosUITests/BarMenu.swift) taps a menu item and waits up to 3 s for it to go away.
  If it is still there (the menu still open), it prints `kosmos#11541: the menu ignored a tap on <item>; tapped it again`
  and taps once more. If the item is still there 3 s after that, the test fails, naming the item.
- `BarMenu.choose` uses it, which covers all 16 calls.
- `TitleMenuUITests` taps "Project info" and "Search this chat" directly, and both now go through `tapItem`.

Every item's label appears only in its menu, and each action can safely run twice (an `infoOpen = true`, or a search
row that only puts the cursor back when it is already open). So the second tap needs no same-place check. Round 1 found
such a check would skip the retry silently if the frame was read while the menu was still opening.

## Rejected

- A longer keyboard wait in the failing test: the action never ran, so a longer wait only fails later.
- A change to ChatView's search focus: the recording shows the menu never acted, so the search code never ran.

## Weakest premise

That a real touch is never ignored the same way. This cannot be measured on a simulator. If it does happen, a person taps
again, which is what the helper does. The printed line lets anyone count in CI logs how often the second tap fires.

## Proof

A hosted iOS run of this branch with all UI tests green. A run cannot reproduce a flake on demand, so the proof is that the
helper compiles and every BarMenu test still passes through it. The printed line is how a later run would show the retry
firing.
