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

## The change (web/index.html, holdFloorOnResize and pinToBottom)

Every place in those two that puts a reader at the newest message records where it put them (`__pinnedTop`). A scroll
event that finds a reader who was at the newest message exactly there is that pin arriving late: they have not left.
A scroll of the reader's own is at another place and is judged as before. `__markReader` forgets the pin, so a repaint
that restores a place in the same box is never taken for it.

kosmos#9474 is the same late event with the box shrunk instead of the content grown; its rule is unchanged.

## Not chosen

- Judging by the last known content height: a reader back in the conversation, scrolling down past the old end while
  pictures load above, would be taken to the newest message.
- A longer wait in the check: it would hide the defect.

## Weakest premise

That the reader's own scroll never ends on exactly the pinned number while its event is still pending. If it did, they
are where the page put them, so treating them as at the newest message is right.

## Scope

The project room's own pins outside the hold (the phone keyboard fit, the three around a send) record too. The assistant
side chat (`asp-th`) and the archive are pinned in other places and do not use this hold, so nothing is recorded there.

A scroll event usually clears the record through `__markReader`. That is enough: a second scroll event needs the box to
have moved again, by a new pin, which records, or by the reader, who is then judged by where they are.

## Tests

- `web.picture-hold-11094.test.js`: the race, its control (the reader scrolls), the repaint, and that every pin records.
- `docs/browser-checks/render-dm-picture-hold-11094.js`: the race and its control in Chromium and WebKit, engine anchoring
  on and off. On the page as it was, the three anchoring-off arms fail at 343 px.
