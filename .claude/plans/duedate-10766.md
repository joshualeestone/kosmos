# duedate-10766: an empty date says it is empty, and your own messages carry your initial

Cards: kosmos#10766, kosmos#10767. Both found in the pre-cut test of main for 0.8.57; both are in 0.8.56 too.

## What changes
- **#10766.** WebKit (the Mac app, Safari) draws an empty `<input type="date">` as today's date, in the colour of a set
  one. The task page's Due and the hold's "Until" now sit in a `.dt-box`; while the field is empty (`.dt-empty`) and not
  focused, its own text is not painted and the box says "No date" / "No date yet". Focused, the browser's own field shows,
  quieter. The field's name carries the same words for a screen reader, because WebKit reads the drawn date aloud too.
- **#10767.** The four rows that draw the person's own disc put their initial in it (`youInitial`, the same two facts and the
  same `initials()` as `youFaceHtml`). The letter colour is `.youtint`'s, because in dark mode the disc is darkened by a
  later rule and `--k-bg` was black on black there.

## Considered and left out
- Using `youFaceHtml()` whole inside the disc: it nests a second disc (`.youtint`) with its own ground and an `aria-label`
  inside an `aria-hidden` element.
- A text box in place of the native field: loses the system date picker.
- `#tk-repeat-at` (a time): it always holds a value, 09:00, so it never draws an invented one.

## Weakest premise
That WKWebView in the Mac app paints as Playwright's WebKit does. Both are WebKit on this macOS; the app itself was not
opened for this.

## Checks
- `docs/browser-checks/render-empty-date-10766.js`: Chromium and WebKit, light and dark, judged from pixels, with a control.
- Mutations, recorded in the proof file.
