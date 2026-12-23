# gifinline-11478: a GIF draws inline and animating on the iPhone (kosmos#11478)

## Why

Josh, 12-23 15:30 on his iPad: a GIF sent with /giphy shows as a file card ("giphy-yes.gif, Image, 426 KB") with a still
thumbnail, not inline and animating as on the desktop. 15:31: tapping it opens it full screen and it animates there.
15:32: "We definitely can't roll this version live until that's corrected", so iPhone 1.1 waits on this (build 97).

Measured on main: the sender is right (`engine/gifs.js` attach makes an ordinary image attachment, `image/gif`, kind
image, and `previewFile` serves the GIF itself as its preview). The board draws an image attachment as `att att-image`:
its picture at the message's width, up to 24rem, in an `<img>`, which a browser animates. The iPhone's `FileCard` draws
every attachment with a 64 pt square from `UIImage(data:)`, which keeps the first frame only.

## The change (iPhone only)

- `BoardClient.swift` `loadThumbnail`: a GIF up to 3 MB (`Board.keepsWholeGIF`) is kept whole as the card's picture,
  not shrunk to the 192 px still (a still is one frame, and that is what the card showed).
- `BoardLogic.swift`: `drawsGIFInline` (an image attachment with a picture, present, whose kept picture is a whole GIF),
  `gifDecodePlan` (720 px at most, one card's bitmaps within 24 MB: smaller, then fewer frames), `gifFrameSeconds` (a frame under 20 ms plays at 100 ms, as browsers do), `gifTimeline` (each frame repeated so
  `UIImage.animatedImage`'s even pace keeps each frame's time; past a cap each frame once, total time kept),
  `gifInlineMaxHeight` (240 pt).
- `ChatFiles.swift`: `GIFFrames.decode` (ImageIO, off the main thread, at most 720 px and 200 frames), `GIFPicture` (a
  UIImageView), and `FileCard` draws a GIF on top at the bubble's width with its name and size under it; the first frame
  only with Reduce Motion on. Every other file is drawn as before. Chat, rooms and the task page share FileCard.
- LogicTests: the inline decision with controls (a PNG under a .gif name, a photo, no picture yet, a file gone, too
  large), frame times, and the timeline.

## Rejected

- Drawing every image inline, as the board does: Josh asked for the GIF; photos keep the card he has not asked to change.
- A third-party GIF library: ImageIO and UIImageView do it with no new dependency.
- Changing the sender to post the GIF differently: the record is already right; the board draws it inline from it.
