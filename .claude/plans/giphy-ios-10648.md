# giphy-ios-10648: a GIF that moves plays in its chat card on the iPhone

Card: joshualeestone/kosmos#10648 (claimed:angel), slice 3 of 4. Josh's done line for the card: he types
`/giphy test`, shuffles twice, sends, and the GIF plays on the desktop AND the iPhone. The board slice (branch
giphy-10648) sends the GIF as an ordinary image attachment (`image/gif`); the web page's `<img>` already plays it.
The phone did not: it kept a still 192 px PNG of every picture (BoardClient.smallPicture) and drew it with SwiftUI's
Image, which shows a GIF's first frame only.

## Finished looks like

A GIF with more than one frame, sent in an agent chat or a project room, plays inside its file card on the iPhone,
drawn at its own shape above its name (up to the card's width and 200 pt tall), and is still under Reduce Motion.
Every other attachment draws exactly as before. Tapping still opens Quick Look.

## Calls

- Keep the GIF's own bytes (not a still copy) only when it really moves (more than one frame) and is within the
  existing 3 MB picture cap (thumbnailMaxImageBytes; a larger picture is never fetched). GIPHY's "downsized" is at most
  2 MB. Rejected: re-encoding a smaller animated GIF on the phone (more code, a second encoder path, no need at 2 MB).
- Play with ImageIO's CGAnimateImageDataWithBlock into a UIImageView: frames are decoded as they are due, so a long
  GIF is not held decoded in memory (UIImage.animatedImage would decode every frame up front). Rejected: a SwiftUI
  TimelineView over frames (re-decodes or caches every frame itself).
- A generation counter stops a running animation when the GIF changes, Reduce Motion turns on, or the view goes.
- Still (first frame) under Reduce Motion and, from iOS 17, with Auto-Play Animated Images off.
- Plays only while in a window (a UIImageView subclass reports didMoveToWindow). Known residual: a collection-view
  cell kept hidden in the hierarchy for reuse is still in a window, so its GIF can keep decoding until the cell is
  reused or removed. Accepted: at most 8 GIFs are ever kept whole (gifKeepCap), so at most 8 can play, and each
  decodes one frame at a time.
- Laid out from the GIF's header size (aspectRatio, up to the card's width, at most 200 pt tall) with the first frame
  set at once, so the cell is measured at its real height before any frame plays.
- Memory: at most 8 kept whole (BoardClient.gifKeepCap, order in Board.gifKeepOrder), ordered by when their row last
  appeared, so the cap lets go of the GIFs off screen longest. A GIF let go loses its bytes without any decoding, its
  card shows the file's symbol, and it is fetched whole again when its row next appears. A memory warning lets every
  kept GIF go and bumps gifGeneration, which keys a second, GIF-only task on each row (ChatView, RoomView; the
  row's own thumbnail task is unchanged, so no other thumbnail is cancelled), so rows on screen
  fetch their GIF again at once; a GIF on its way then is released (gifLoading) and asked again at once, and its
  stale answer is dropped. A chat closing leaves the kept GIFs: they are
  capped, and the room or the next chat may be drawing them.
  Residual: more than 8 GIFs on screen at once (in practice only one message carrying more than 8, since each GIF card
  is up to 200 pt tall) re-downloads them as rows appear, and a GIF the cap lets go while on screen shows the symbol
  until its row appears again. Accepted: /giphy sends one GIF per message.
  After a memory warning the rows the lazy stack holds (on screen and just beyond) fetch their GIF again at once; by
  design, since those are the ones the person is looking at.
- Deferred: FileCard and GifPicture hold the GIF's bytes as a field. FileCard already held its picture's bytes before
  this change; Data keeps them behind a reference, and GifPicture compares the attachment id, not the bytes.
- Layout ratio clamped to 1:4 .. 4:1 so an extreme GIF stays visible; the picture fits inside its box.
- Layout: width capped at 200 pt times the GIF's ratio, so its height never passes 200 whether or not the bubble
  offers a height, and with no size offered at all GifPicture answers that bound (GifPicture.maxHeight), never the
  GIF's pixel size; drawn from the card's left edge (the name row below is inset 12 pt), inside the card's rounded
  corners. To check on the hosted build with a square and a portrait GIF in a
  person's and an agent's bubble.
- Room and chat both draw files with FileCard and load pictures with BoardClient.loadThumbnail, so one change covers
  both.

Weakest premise: that iOS sizes the GIF as read here in every bubble (the width cap and sizeThatFits); nothing
compiles or draws on this Mac, so the hosted build and a screenshot are the proof. The animation block's queue is not
named by the ImageIO header (CGImageAnimation.h: "The system executes this block on the main queue").

## Verification

- LogicTests drive BoardClient.loadThumbnail against the fake world: a moving GIF kept byte for byte, the cap letting
  the oldest go, a GIF let go fetched again, a row appearing again making its GIF newest, a chat closing leaving GIFs, a
  memory warning letting all go and moving gifGeneration, and a GIF on its way across a warning asked again at once with the stale answer dropped. Pure helpers:
  Board.animatedGif, Board.gifPixelSize, Board.gifKeepOrder.

- LogicTests: Board.animatedGif true for a two-frame GIF; false for one frame, a two-frame TIFF, empty data, a bare
  GIF header, and a GIF over the cap.
- LogicTests: Board.gifTyped knows a GIF by its type (any case, with parameters) or its name, and not a PNG.
- Compiles and logic tests run on the hosted Macs (ios.yml, on the PR). No simulator on the fleet Mac.
- A GIF card grows from the 64 pt row to the GIF's height when its bytes first land (the attachment carries no size,
  so it cannot be reserved). A GIF let go while its card is on screen keeps its box (FileCard's seenGifSize) with the
  symbol in it until the bytes return. To check on the hosted build: a GIF arriving while the reader is at the end
  of the chat, and a memory warning with one on screen.
- On Josh's iPhone, at the card's done check: a tap ON the playing GIF (not its name row) opens Quick Look. The
  GIF is a UIImageView (user interaction off by default) inside the card's Button label with a content shape; no
  hosted UI test taps it.
- On the device: Josh's install of the next build, with a GIF sent from the board slice.
- A playing GIF has no pause control of its own: it stops under Reduce Motion and, from iOS 17, under Auto-Play
  Animated Images off, the system's own switches. A deliberate call matching the web board's <img>, not a claim of
  WCAG 2.2.2 compliance, which asks for a pause control in the content itself.
- A row's GIF-only task stops at its next GIF once cancelled (a memory warning re-keys it), so a cancelled task never
  marks a later GIF as asked under the new one.

