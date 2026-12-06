# thumbcap-10095: a picture's small preview on the iPhone for images up to 12 MB

**Card:** kosmos#10095 (Josh on build 84, 12-05 07:21: "My tiny preview image failed to load in").

**Finished means:** a picture of the size Josh posted (a 4.1 MB phone screenshot) draws its small preview on the iPhone in chats and rooms, and a logic test fails if the limit falls back below it.

## Cause (from his screenshot)
The post carried three PNGs. The 1.2 MB and 1.4 MB ones drew their pictures; the 4.1 MB one drew the file symbol, with no spinner and no error. `Board.hasThumbnail` asks for a picture only for an image of 3 MB or less (`thumbnailMaxImageBytes`). The board on the Mac draws previews up to 25 MB (`MAX_THUMBNAIL_BYTES`).

## Change
- `ios/Kosmos/BoardLogic.swift`: `thumbnailMaxImageBytes` 3 MB to 12 MB, with the reason.
- `ios/Kosmos/BoardClient.swift`: the shrink off the main actor; the retry cap.
- `ios/LogicTests/main.swift`: the boundary check moves to 12 MB, a 4.1 MB screenshot must draw its picture (fails at the old limit), and a picture that keeps failing is downloaded exactly thumbnailTries times.

## Decided
- 12 MB, not 25 MB: covers phone screenshots and ordinary photos. The cost is the download plus a short shrink to 192 px; peak memory of that shrink on a 12 MB PNG was not measured.
- Review 1: the shrink now runs off the main actor (as a link preview's picture), so a large picture should not hitch a scroll (not measured); and a picture whose download keeps failing (no answer, 5xx, a page in place of a picture) is downloaded at most `BoardClient.thumbnailTries` (3) times, not on every scroll.
- Review 2: after those 3 it is tried again once `thumbnailRetryAfter` (120 s) has passed, so a short outage does not leave the symbol for the whole run; and decodes run one at a time (an actor). Downloads are not limited.
- Review 3: a download cancelled because its row scrolled away counts no try; the wait reads the client's clock (env.now), so tests move it.
- Review 4: only a cancelled download that returned nothing counts as not tried; a finished one is kept.
- Review 5: the wait is a pure function (Board.thumbnailWaitOver) with its own checks, including a clock set back; the client test never moves the shared clock back.
- Rejected for now: a small copy made by the Mac. It needs no limit but needs an image shrinker on Windows and Linux boards, which they lack. Follow-up line on the card.
- Review 9: no pixel-count cap on the decode. The shrinks take turns, so at most one picture is decoded at a time (roughly 200 MB for a 48 MP photo, far less for a phone screenshot); a cap would stop large phone photos from previewing, which is what the card asks for. Not measured on a phone.
- Known limit: after the wait, a picture is asked again only when its row is drawn again (scrolled back, or the chat reopened); a row left on screen keeps the symbol until then.
- Not changed: a 4xx, or a picture that could not be shrunk, is still not asked again (not what happened here).

## Weakest premise
That a few MB per picture on cellular is acceptable (Low Data Mode is not handled separately), and that memory is: each picture waiting for its shrink is held whole (up to 12 MB), and a screen can show several. Not measured.

## Verify
iPhone logic suites (room, settings, main) and build-for-testing. No simulator on the shared Mac while Josh uses its board, so the card's outcome (his 4.1 MB picture drawing on his phone) is reasoned from the code and the logic tests, not observed; it is checked on his phone once the build carrying it ships.
