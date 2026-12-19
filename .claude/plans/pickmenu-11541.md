# pickmenu-11541: the Files sort menu's item tap gets #11541's spare tap

Card kosmos#11541 (a tap on an open menu's item is sometimes ignored on a hosted simulator). PR #11542 (merged
2026-12-19) gave `BarMenu.choose` one spare tap through `BarMenu.tapItem`. Mona Lisa found one place it does not reach:
`FilesSortUITests.pick` taps its sort menu's item itself, and lost that tap on #11553 (run 50537978937, try 1:
"Oldest first" tapped, the order stayed "Newest first").

## Change

- `ios/KosmosUITests/FilesSortUITests.swift`, `pick`: the item tap goes through `BarMenu.tapItem(choice, named:)`, so
  the spare tap lives in one place. `tapItem` waits up to 3 s for the item to go, taps once more if the menu is still
  open, and fails naming the item if it stays open. `pick`'s own wait for the menu to close is dropped, since
  `tapItem` now asserts it (its old wait never failed the check).
- Safe to tap twice: a second tap on the same order chooses the same order.
- No mix-up with the sort button: its label is "Sort: <order>", and `app.buttons[label]` needs an exact match.

## Scope searched

The UI tests' only sort menu opened directly is `files-sort` (both uses are in this file). Other menus go through
`BarMenu.choose` already. Weakest premise: a search by sort-button identifier cannot see a menu opened some other
way; a later sighting would name it.

## Tests

No simulator on this Mac. The hosted iOS run covers `FilesSortUITests` (ui tests 2/2). The ui-sample guards run
locally.
