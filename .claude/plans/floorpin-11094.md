# floorpin-11094: a reader at the newest message stays there when pictures load close together

Card: kosmos#11094 (Josh, 2026-12-14: the conversation keeps jumping back up).

## What happened

In the 0.8.68 cut (2026-12-19) `render-dm-picture-hold-11094` failed once and passed on its retry: a reader at the newest
message ended 343 px above it with all three pictures loaded. It is a real defect, not a slow test.

1. One picture of a reply loads, and the page pins the reader to the newest message.
2. The next picture takes its height before that pin's scroll event has run.
3. The event measures one picture of gap, marks the reader as having left, and the size observer, which follows only a
   reader at the newest message, leaves them there. From then on new messages do not move them either.

Made to happen on purpose, it fails every time on the old page: 343 px in Chromium and WebKit. 48 runs of the old
check on this Mac did not hit it by chance, so a run of the old check alone cannot show the fix works.

## The change (web/index.html)

Every write that puts a reader of these boxes at the newest message (returning from the Work view included) calls
`__notePin`, which records where that was two ways: the scroll number, and every message and picture on screen with its
place there. `__atOwnPin` says the reader is still there when either one matches.

"Is this person at the newest message" is asked in one place, `threadAtBottom`, which knows the pin as well as the gap.
Both painters (`setThread`, `paintThreadInto`) ask it there, and so do the room's poll, its scroll to the end, its post,
the Work view, the phone fit, the read-failed line and the update hold; most of them measured the gap themselves before.
Only the scroll listener in `holdFloorOnResize` (the miss in the cut) measures for itself, because it needs the box's old
height. The poll is the one that showed why: `paintRoom` pinned the reader, then `loadRoom`, which had measured the gap by
itself, put them back on the message they had been at, 130 px up in the check. A unit test counts the places that measure.

Both records are needed. A picture growing above the view, with the engine's scroll anchoring on, changes the number and
leaves what the engine held in place; a picture growing in the view can move the messages under it and leaves the number.
Everything on screen is recorded, not one message, because the engine chooses what it holds: WebKit held a lower message
while a picture in the first one grew, and the first version of this missed that by 856 px. A reader's own scroll changes
the number and moves all of it; nothing in these boxes is sticky or fixed. `__markReader` forgets the pin, so a repaint
that restores a place in the same box is never taken for it.

The archive is painted into the room's box, and opening one with pictures left the reader above its newest message every
time on the old page (856 to 2,590 px in the check): nothing watched its pictures. It opens through `pinToBottom` now, and
`paintArch` points the size watch at its pictures, as the room's painter does. An archive that arrives while the room is
hidden (the reader went to the Work view meanwhile) cannot be pinned then, so `pjArchOpen` first says the reader is at the
newest message, and the box's own observer pins it when it is shown.

kosmos#9474 is the same late event with the box shrunk instead of the content grown; its rule is unchanged.

## Not chosen

- `scrollTop >= ` the last pin instead of the two records: with anchoring on, a reader who scrolls up while a picture
  above grows is past the number and would be dragged back. Measured: the controls fail in both engines.
- Judging by the last known content height: a reader back in the conversation, scrolling down past the old end while
  pictures load above, would be taken to the newest message.
- A longer wait in the check: it would hide the defect.

## Weakest premise

That a reader's own scroll never ends on exactly the pinned number, or with a message or picture in exactly the same place,
while the pin's event is still pending. If it did, they are where the page put them, so "at the newest message" is right.

## Scope

The assistant side chat (`asp-th`) scrolls itself and has no hold, so nothing is recorded there.

The scroll listener records the place afresh whenever it measures the reader at the newest message, so the record does not end
with the pin's own event: a picture can grow later and a repaint land before the size observer has followed it. A reader known to be there only by the pin keeps that same pin, so a slow scroll
up in steps under a pixel (a 2x screen) adds up and is seen as leaving. Recording afresh there too was tried and let them
creep 60 px up and still be pulled back.

## Tests

- `web.picture-hold-11094.test.js`: the race, with and without a picture above moving the number; its controls (the reader
  scrolls in that moment); the repaint, a hidden box, that every pin on the page records, and that the question is asked
  in one place.
- `docs/browser-checks/render-dm-picture-hold-11094.js`: the race made on purpose, in the direct conversation and the
  project room, in Chromium and WebKit, anchoring on and off: content growing at the end, above the view too, and with a
  repaint (before the pin's event, and after it); controls where the reader scrolls up; and the archive opened before its
  pictures load, and arriving while the room is hidden; and the room's own poll bringing a post. The old page fails it in both engines, anchoring on and off.
