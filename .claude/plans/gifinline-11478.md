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

- `BoardClient.swift`: `loadThumbnail` still keeps the 192 px still for every picture, and for a GIF (`Board.keepsWholeGIF`:
  up to 5 MB, the most the computer fetches for a GIF (engine/unfurl.js IMAGE_MAX), a canvas up to 4096 x 4096) also its whole file, in `gifPictures`: the newest 8 and at most 24 MB in all, kept
  through a memory warning and a chat closing (letting one on screen go would shrink its card under the reader); one past
  the caps is fetched again when its card is drawn again, and its shape stays in `gifShapes`, so its card keeps its room and shows its still meanwhile. The decoded frames, the large part, are in an NSCache.
- `BoardLogic.swift`: `keepsWholeGIF`, `drawsGIFInline`, `gifShape` (the canvas from the header, so the card keeps the
  picture's room before its frames are ready), `gifDecodePlan` (720 px at most; one card's bitmaps within 24 MB:
  smaller, then fewer frames), `gifFrameSeconds` (a frame under 20 ms plays at 100 ms, as browsers do), `gifTimeline`
  (each frame repeated so `UIImage.animatedImage`'s even pace keeps each frame's time; past 2000 slots scaled in
  proportion), `gifInlineMaxHeight` (240 pt; the board allows 24rem).
- `ChatFiles.swift`: `GIFFrames` (one decoder actor, one GIF at a time off the main thread, stopping when the card stops
  waiting; a shared NSCache of decoded frames, 48 MB, so a reused cell plays at once; a card lets its frames go when it scrolls away), `GIFPicture` (a UIImageView that
  takes the offered width and its shape's height, no more than 240 pt), and `FileCard` draws a GIF on top at the
  bubble's width, its still in the same room until the frames are ready, its name and size under it; only the first frame
  decoded and shown with Reduce Motion on. Every other file is drawn as before. Chat, rooms and the task page pass `gifPictures`.
- LogicTests: the inline decision with controls (a PNG under a .gif name, a photo, no file yet, a file gone, over 5 MB,
  a vast canvas), the header shape, the decode plan, frame times, the timeline, and `loadThumbnail` keeping a GIF whole
  beside its still (a PNG control), keeping it through a memory warning, letting the oldest go past the cap and fetching it again.

## Rejected

- Drawing every image inline, as the board does: Josh asked for the GIF; photos keep the card he has not asked to change.
- A third-party GIF library: ImageIO and UIImageView do it with no new dependency.
- Changing the sender to post the GIF differently: the record is already right; the board draws it inline from it.
