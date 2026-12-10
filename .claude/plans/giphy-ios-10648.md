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
  appeared, so the cap drops the GIFs off screen longest. A dropped GIF's bytes go without any decoding: its card
  shows the file's symbol and it is fetched whole again when its row next appears. All kept GIFs go when a chat closes
  and on a memory warning (on-screen cards then show the symbol until their row appears again), and a GIF still on its
  way then is not kept (gifGeneration).
  Residual: a single message carrying more than 8 GIFs re-downloads them each time its row appears and one of them
  shows the symbol. Accepted: /giphy sends one GIF per message.
- Deferred: FileCard and GifPicture hold the GIF's bytes as a field. FileCard already held its picture's bytes before
  this change; Data keeps them behind a reference, and GifPicture compares the attachment id, not the bytes.
- Layout ratio clamped to 1:4 .. 4:1 so an extreme GIF stays visible; the picture fits inside its box.
- Layout: width capped at 200 pt times the GIF's ratio, so its height never passes 200 whether or not the bubble
  offers a height; aligned left with the name. To check on the hosted build with a square and a portrait GIF in a
  person's and an agent's bubble.
- Room and chat both draw files with FileCard and load pictures with BoardClient.loadThumbnail, so one change covers
  both.

Weakest premise: that CGAnimateImageDataWithBlock's block runs on the main queue (Apple documents it as delivered on
the main queue); the view is touched only there.

## Verification

- Not unit-tested: BoardClient's keepGif/stillGif, the memory-warning stilling and the previewGeneration gate.
  BoardClient needs UIKit and the network env, which LogicTests (UIKit-free) cannot build; the order and cap they
  rely on are the tested Board.gifKeepOrder.

- LogicTests: Board.animatedGif true for a two-frame GIF; false for one frame, a two-frame TIFF, empty data, a bare
  GIF header, and a GIF over the cap.
- Compiles and logic tests run on the hosted Macs (ios.yml, on the PR). No simulator on the fleet Mac.
- On the device: Josh's install of the next build, with a GIF sent from the board slice.
