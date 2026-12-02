# #9470: click-to-zoom in the file preview (2x steps to 8x, then back)

Card: https://github.com/joshualeestone/kosmos/issues/9470 (Josh 11-30 08:41 CST). Josh's screenshot held a private document: never ask for it.

## Measured on main 5345d2463b
- The viewer is `pvOpen` in web/index.html (~80700): images and PDF pages are one `img.pv-media` in `#pv-stage`; PDF pages flip
  through `pvPdfPager` (`back.pvFlip`, arrow keys, a touch swipe). Escape and the X call `pvClose`; a click on the dark closes.
- A PDF page picture is at most 1024 px on its long side (engine/pdfpages.js, and qlmanage's first page), so 8x of it is blur.

## Slices
1. Zoom, web/index.html only. Click: 1, 2, 4, 8, then 1, about the point clicked; cursor zoom-in, and zoom-out at 8x. Drag or
   wheel pans. Escape, the X and a click on the dark go back to 1x first, then close. A page flip goes back to 1x. Keys + - 0.
   Touch: pinch, and a double-tap steps. A small "2x" chip, said to a screen reader. Text and spreadsheet previews unchanged.
2. Sharp PDF pages: the board draws a larger picture of the page on demand, asked for on the first zoom of a page.

## Decided
- The zoomed picture fills the stage (the stage grows to the space above the buttons), not just its own fitted box.
- The system zoom-in / zoom-out cursors, which are the magnifier with + and - asked for.
- A click on the dark while zoomed goes back to 1x too, as Escape does; it closed before, and losing the place by a slip is worse.
- Weakest premise: that the browser's scaled image of a large photo stays smooth at 8x on an older Mac.

## Slice 2, designed from the code (08:5x CST 11-30), own branch after slice 1
- `pdfpages.render(file, index, out, side = 1024)`: the SCRIPT takes the side as an argument (a whole number, 1024 or 4096 only).
  The drawing map is keyed by `out`, so the larger picture is its own drawing; MAX_AT_ONCE and the sandbox are unchanged.
- Routes: `?page=N&zoom=1` on the three preview routes; anything but `zoom=1` is ignored. Page 1's larger picture comes from
  PDFKit too (Quick Look's page 1 stays the plain one). Not a Mac, or it cannot be drawn: 404, and the viewer keeps the plain one.
- Cached beside the pages as `<hash>-p<N>z.png`: kept by dropOtherStamps (same `<hash>-p` start), and its own keepNewestPages
  pattern with a small keep (8), since each is several times a plain page. Attachments' previewFile needs the same, beside its own.
- Viewer: on the first zoom of a page, load the larger picture off screen and swap `src` when it has loaded and the page is the same;
  same shape, so nothing moves. A flip drops it. The pager's `load` handler must not clear a dim that belongs to a flip.
- Images: the preview route serves the image file itself (attachments.previewFile, to 25 MB), so they are already full size (read,
  to be shown by a test that the bytes served are the file's).

## Review round 1 (09:05 CST 11-30): 0 BLOCKER, 0 MAJOR; 9 MINOR and 3 on the check, NITs
Fixed: the opening animation cannot undo a zoom; a picture or stage that changes size is fitted again (no window listener, so
nothing is kept after closing); a pinch let go near whole is whole; a lost release or Ctrl+click does not pan; WebKit's trackpad
pinch; a pinch may begin beside the picture; the level is said to a screen reader both ways; a page that failed to draw does not
zoom. Check: 2% scale, far edge, resize, a drag let go on the dark, a lost release, ctrl+wheel, opening from a card, every page error.
Kept: the stage's growth on the first zoom is not animated. Not checked: WebKit's gesture events (Playwright cannot send them).

## Slice 2, review round 1 (10:35 CST 11-30): 0 BLOCKER, 2 MAJOR, 8 MINOR; what was measured, and done
- MAJOR, crop: MEASURED, Quick Look draws the CropBox (739 x 1024 for a 468 x 648 crop). Page 1's larger picture is the CropBox
  too; the swap is refused when the shapes differ by over 1%.
- MAJOR, disk: MEASURED, a page of noise is 14 MB as PNG, 5 MB as JPEG; text about 1 MB either way. JPEG, refused over 16 MB,
  8 kept per PDF, 40 over all Files lists, apart from the plain pages' cap. Attachments have no cap across attachments (they
  go with the attachment).
- Fixed: the reserved name; no swap before the plain page is loaded and shown; a late larger picture does not end a flip's dim;
  the pin is lifted when a plain page shows; px max-height; a larger picture that will not show puts the page back; a failed
  drawing is remembered; asked from 1.2x.
- Kept: a Files-list GET reads the picture whole, as its plain pages do; the swap's refit can cut the 160 ms zoom short.

## Slice 1, review round 2 (11:49 CST 11-30): 0 BLOCKER, 0 MAJOR (converged); 4 MINOR, all on the check, 6 NIT
Fixed: two cases that could not fail (ctrl+wheel rest, the opening animation), and cases for a pinch begun beside the picture, a
pinch let go near whole, a tap on a phone's dark, and pages that cannot be drawn. NITs: the level is said once it rests; the X has
a hover over a zoom; a long press is not a tap. Kept: no iOS long-press menu on the picture (Download is under it).

## Slice 2, review round 2 (12:30 CST 11-30): 0 BLOCKER, 0 MAJOR (converged); 5 MINOR, 3 NIT
Fixed: a page zoomed while it was still arriving is made sharp when it lands; a failed ask is asked again at the next step; the
restore survives a flip; a file that could not be read is not remembered as undrawable; one plain pixel of rounding is not another
shape. Tests: Quick Look's shape for plain, cropped and turned pages, the old file's larger page dropped, the cap of 40, the
failure memory. Not tested: the restore listener, phone pins, transparent pages. Kept: "first page only" wording on a zoom timeout.
