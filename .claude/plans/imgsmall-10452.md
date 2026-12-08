# kosmos#10452 slice 1: a smaller copy of a large image, beside the original

## The call
When a person attaches an image that is over 2 MB on disk, or whose longest side is over 2048 px (read from its
header), the board makes a smaller JPEG copy (longest side 1600 px, quality 80) beside it as `.smaller.jpg`, before the
upload is answered. The note the agent receives names the copy first and the original after it, each with its facts:

    [attached file: /…/.smaller.jpg (a smaller JPEG copy: image/jpeg, 1600x1200, 310 KB); the original: /…/IMG_1.jpg (image/jpeg, 4032x3024, 6.1 MB)]

The original is never changed. The row the page draws is unchanged: the copy is for the agent.

New module engine/attachsmall.js; wired into the upload route after the office-text rendering (#6098), the same place
and the same "never fails the upload" rule. wireNote (engine/attachments.js) names the copy when it is there.

## Review round 1 (fixed)
- No copy when the header says the longest side is already 1600 px or less (sips -Z enlarges).
- No copy for a GIF or WebP (can be animated; a JPEG would be one frame). The note says "a smaller JPEG copy".
- A copy no smaller on disk than the original is dropped (covers HEIC, whose size is not read).
- The upload waits at most 15 s for its copy, queue included; a copy that lands later is named in later messages.
- (Superseded in round 4: the leftover sweep was removed; a crash leftover stays, its name reserved.)

## Review round 2 (fixed)
- Only an image that wants a copy joins the queue; anything else is answered at once.
- No copy for a header claiming over 50 MP (100 MP until round 6) (sips has no memory limit here).
- Off macOS with no test resizer, no work at all.
- A copy is not written into a folder whose record was taken back (the person left).
- `.smaller.jpg` and the temporary pattern are reserved names in storedAsIs.

## Review round 3
- FIXED: an image whose size is not in the bytes read (HEIC, or a JPEG whose frame header sits past 256 KB) is asked
  its size by `sips -g` (header only) before any copy; huge, already small, or unknown gets none. Measured on this Mac:
  `sips -g pixelWidth -g pixelHeight` on a real HEIC prints `pixelWidth: 3000` / `pixelHeight: 2000`, which the probe reads.
- DEFERRED: a large transparent PNG's JPEG copy is flattened (sips puts it on an opaque background). Phone photos have
  no transparency; a Mac screenshot is opaque except a window shot's shadow. The original is still named, so the agent
  can open it. Named in weakest premises below.
- DEFERRED: no count of copies that missed the upload's wait. A late copy is still named in later messages, and the
  original always is, so a miss is visible only as a message without the copy.

## Review round 4
- FIXED: only a JPEG, PNG or HEIF photo by its bytes reaches sips (a TIFF, PSD or RAW only named .png is never
  decoded on upload); an animated PNG (acTL before IDAT) gets no copy. GIF and WebP are not on the list.
- FIXED: the leftover-temp sweep was removed and the comment corrected: each upload has its own folder and one try,
  so a crash leftover stays; its name is reserved in storedAsIs, so it is only disk.
- FIXED: the real `sips -g` reading is tested on a Mac (a HEIC made by sips from the built PNG).
- DEFERRED: an animated HEIC sequence or AVIF is not detected; AVIF is not on the list at all, HEIC sequences are rare.
- DEFERRED: the copy is a dot name (.smaller.jpg). Some agent tools hide dotfiles in globs; the note gives the full
  absolute path, which every provider's file tools open. Not measured per provider: named in weakest premises.

## Review round 5
- FIXED: at most 4 copies wait or run at once; past that an upload gets no copy at once (its original is named).
- FIXED: the comment says the pixel ceiling holds because JPEG and PNG decoders read the same header fields.
- DEFERRED: EXIF orientation is not measured: the note's size is the copy's own frame header, so it is consistent with
  the copy, but whether sips keeps the orientation tag is not checked. Weakest premises below.
- DEFERRED (NIT): the head is read up to three times per image; bounded at 256 KB each.

## Review round 6
- FIXED (BLOCKER): the test file is listed in tools/node-macos-only.txt (its real sips arms run only on a Mac).
- FIXED: the pixel ceiling is 50 MP (a 48 MP phone photo fits; a 16-bit 100 MP PNG would decode to near 1 GB).
- FIXED: the animated-PNG check walks the chunks, so "acTL" inside a text chunk is not the chunk.
- FIXED: the header says an upload past the queue cap gets no copy and none later.
- FIXED: the route skips the copy when the client has already left.
- FIXED: the real-HEIC probe test skips, not fails, on a Mac that cannot write HEIC.

## Review round 7
- FIXED: make() catches a throw in its synchronous checks, and the route adds .catch(() => null) as for the text
  rendering, so a failed copy can never fail the upload.
- FIXED: one copy of the note's example (in wireNote's doc comment); the test header no longer implies Linux runs it.
- DEFERRED: the head is read up to three times per image (bounded, 256 KB each).

## Review round 8 (the cap; one BLOCKER open, so round 9 follows)
- FIXED (BLOCKER): engine.reachable.test.js excuses the three test seams (setResizer, setProber, setWaitMs).
- FIXED: a HEIF photo is always asked its size, whatever its size on disk, and its JPEG copy is kept even when no
  smaller on disk: for a HEIC the copy is a format many agents can open, not only a shrink.
- FIXED: the HEIF brand comment says an AVIF carrying mif1 is copied too (sips reads it).
- DEFERRED (NIT): the route's source pin is exact text; it says why (the route needs a whole board).
- DEFERRED (NIT): an upload whose client left waits out the copy before discardStored; nobody is waiting on it.

## How the copy is made
macOS `sips` in a subprocess with a 20 s timeout, to a temporary dot name, then renamed into place only when it reads as
a JPEG. One copy at a time (a burst of uploads queues). A person's file is never decoded in the board's process.

## Rejected
- Replacing the original with the smaller one: the card says the original is kept, and a person may want the detail.
- Making the copy lazily when the message is sent: the send path is synchronous and must stay fast.
- A JS image decoder: hostile bytes would be decoded in the board's process.

## Weakest premises
- Off macOS there is no copy (Windows and Linux boards keep today's behaviour). A Windows resizer (PowerShell and
  System.Drawing) is a follow-up if Windows users send phone photos.
- (Superseded in round 8: a HEIC of any size on disk is asked its size by sips -g and copied when over 1600 px.)
- The thresholds (2 MB, 2048 px, 1600 px) are judgement, chosen so an ordinary screenshot (1280x720, a few hundred KB)
  is never copied and a phone photo (12 MP) always is.

- A transparent PNG over the threshold gets a flattened JPEG copy (review 3, deferred above).

- The copy's path starts with a dot; an agent tool that lists folders may hide it, but the note names it in full.

- A phone JPEG's EXIF orientation in the copy is not measured.

- On a slow Mac a copy that misses the upload's 15 s wait is not named in a message sent before it lands; sending
  again after it lands names it, and nothing makes it again if it failed.

## Tests
engine/attachsmall-10452.test.js: real PNGs built in the test; on a Mac the real sips makes a 1600x1200 copy, elsewhere
a stand-in resizer; a large image gets a copy and the original's hash is unchanged; a small image gets none (the
resizer is never called); a file large on disk is copied whatever its header; a PDF never is; a failing resizer or one
that writes a non-JPEG leaves nothing; the note names the copy first; the upload route makes it before answering
(source pin). Mutants, each red: the note not naming the copy; every image copied; the route hook dropped; a non-JPEG
accepted.
