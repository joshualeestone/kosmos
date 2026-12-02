# forcelist-9698: the next build (82) puts every phone on the New chat list once

Card: kosmos#9698. Angel, 2026-12-02. On main after #9645 and #9710 (#9697), both merged.

## Why

Splinter's call (12-02 06:58), on Josh's 12-01 question of why the new list is not the default: the old list is being
retired, so the next build (82; 81 is out) puts every phone on the New chat list once, whatever its switch says. Josh's phone read off after
updating to 79, and #9645 alone keeps a stored off.

## Finished looks like

- On the first launch of a build with this change that can read storage, the switch is set on and a one-time marker
  (`kosmos.chat.newlist.once9698`) is stored, so it never happens again; a person who turns it off afterwards keeps that.
- Board.newListOnce does it, called in KosmosApp.init inside `if FreshInstall.run()`, so a launch before the first unlock
  does nothing and the next readable launch does it.
- LogicTests: stored off and no marker reads on and sets the marker; off after that stays off; never set reads on;
  control: a second launch does nothing.
- ios.fresh-install-9471.test.js reads the init's whole first statement (control: the call moved outside
  FreshInstall.run() fails it).
- The board's chat-open counts for 82 show new-list opens from Josh's phone from its first open (read after release).

## Decided

- Inside FreshInstall.run(), not before it: before the first unlock preferences read as empty, and writing then would set
  the marker on a store that is not the real one.
- A marker rather than comparing builds: once per phone, not once per build, as the card asks.
- With #9697 (#9710), which this branch sits on: the #9697 capture (Board.listSwitchLaunch) runs before newListOnce, so the
  report says what came through the update, and when the once sets the switch the note is moved to on (listSwitchChanged),
  so the next build does not read the forced on as a gained on. LogicTests walk that order.
- Rejected: removing the switch now (Splinter: kept at least until the new list's phone counts are read).

## Reading the list-switch report after this

Not stated in the board's note (three review rounds each found a new way the added sentence was wrong): on each phone,
the first build that carries `newListOnce` reports the value from before the force, and from then on its stored value is
on unless the person turns it off, so `value: on` and `prev: on` no longer mean the person chose on, and `unset` is
seen only at an install's very first launch. Read later reports with that in mind.

## Weakest premise

That overriding a deliberate off on every phone is wanted: it rests on Splinter's call answering Josh's question, not
on a ruling from Josh himself. Reversible (a later build can stop forcing), and in policy on a beta with no users.

Also: a run that began before the first unlock (a push launch) keeps the stored off for that whole run and flips at the
next cold launch, so the 82 count can miss a first open or two without the fix having failed. And the marker and the
switch share storage: a wipe that took the marker but kept a stored off would force on once more, the intended state.
