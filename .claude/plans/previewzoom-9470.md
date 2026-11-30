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
