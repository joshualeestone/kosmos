# roomback-9644: a project room behaves as in build 83 again, and its list puts a sideways shift back (kosmos#9644)

## Why
Josh on build 84 (12-05, his first long test of a project room, iOS 26.7): the list jumped as he sent, an agent's post sat
against the left edge with no margin, and the message box stopped taking taps, again and again, until he left the room and
came back ("tapped about 25 times"). His phone's three reports each end "no post drawn after the keyboard went down, list
rebuilt", seconds before he found the box dead. Not reproduced before this was written.

## Finished looks like
- In every build a person gets, a room does none of the three things build 84 added: no look for a blank when posts arrive,
  when a post arrives, when the room opens or when the keyboard goes down; no drag on the posts taking the keyboard down;
  no pull back to the newest after the person's own post. What build 83 did (the keyboard hold's own look, Try again) is as it was.
- A sideways offset on the room's list is put back, as the chat's list does (kosmos#7420).
- The three parts stay in the code, each behind `RoomView.build84("looks" | "drag" | "pull")`, false outside a Debug sample
  run that sets `KOSMOS_SAMPLE_ROOM_84`. The UI checks that exercise a part ask for it.
- A sample post can be kept as a real one is (`KOSMOS_SAMPLE_ROOM_SEND`, `KOSMOS_SAMPLE_ROOM_ANSWER`, Debug only), and
  `RoomQuickSendsUITests` stages his sitting with it: three checks on the room as shipped and two probes of build 84's room that only print. In CI's list (the lazy arm), because no simulator may be booted on the fleet's Mac while he is using the board.

## Changed after review round 1
- A fourth part is off too: the line "This room went blank and was rebuilt" with its Send button ("report"). It was on screen at each dead box and is not shown harmless. A rebuild that remains says nothing, as in build 83. (This reverses "Removing the report line" under Rejected.)
- "As build 83" means how a room scrolls, rebuilds and treats its keyboard. Other build 84 work stays: the count a room sends when left, the text size setting.
- The sideways lock is on only under the room's id anchor (iOS 26 and later). Below that the room animates its scrolls and the lock's immediate write could stop one.
- An own post is no longer remembered or timed at all when the pull is off.
- The UI class: probes cannot fail on a dead box (typing is guarded), a fourth check stages a sideways shift, and the three checks say plainly they do not show a box coming back after its keyboard went down.

## Changed after review round 2 (whole branch)
- The new UI class found the box by its placeholder, which goes once the box holds words: every check would have failed on a healthy room. It finds it by label now, as ComposerSendUITests does.
- A null frame cannot trap the runner (n()), a probe's own XCTest failures are expected failures, and whether the list was rebuilt is printed from the sample marker.
- RoomKeyboardUITests' drag check asks for "looks,drag", the pair main tested, not "drag" alone.
- Accepted, not changed: the side lock is the one new mechanism a person's build gets, unrun in a room on a device. It is the chat's lock, shipped there since build 16, and only on iOS 26 and later.

## Changed after review round 3 (final, whole branch; nothing on the product side)
- The UI class's 14 s watch is an expected-failure block: it asserts nothing itself, and a row leaving the list between two reads is not a fault.
- Only the probes ask the box whether it has the keyboard.
- Accepted: the tall-room check fails if the room shows its loading words. With the looks off that would be the old blank showing on the simulator, which is worth a red.

## The calls
- All three off, not only the keyboard-down look. That look is the likeliest single cause, but the drag is what takes a
  room's keyboard down at all, and the pull adds moves to a list that was jumping. None is shown harmless.
- Switches, not a revert: the 84 commits are interleaved with their tests and with #9983's rebase; a revert conflicts with both.
- `sampleNoLook` now also answers for "the looks are off", so the four pinned call sites keep their text.

## Rejected
- Fixing the blank itself here: that is the lazy list, and the room's move to the new list (#9983 and its second slice) is the fix.
- Removing the report line ("This room went blank and was rebuilt"): build 83's own look can still rebuild, and the report is how his phone told us this.

## Weakest premise
That build 83's room had no dead box. Nobody tested a room this long on 83. What would change my mind: the box dead on the
simulator with all three off.

## Not verified
Nothing on a phone. The sideways lock in a room is the chat's lock unchanged; what gave the room's list a sideways offset was not caught.
