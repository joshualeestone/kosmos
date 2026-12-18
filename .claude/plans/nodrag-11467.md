# nodrag-11467: no picture, icon or tile can be dragged (kosmos#11467, Josh 12-18)

Josh, 2026-12-18: "Can we make these images and icons where people can't grab a hold of them? Because when you do,
you see the white stroke around it and it feels like a web page instead of something that's inside of an application."
Splinter 08:00: one page-wide no-drag rule; the composer drop and any drag-to-reorder keep working; message text stays
selectable.

## Change (web/index.html)

- CSS: `img, svg, a, video, canvas { -webkit-user-drag: none; }`. WebKit (the Mac app) and Chromium honour it.
- JS: `noDragSource(target)` and one capture-phase `dragstart` listener that refuses a drag starting on img, svg, a,
  video, canvas or picture, unless it is inside an element marked `draggable="true"` (the reorderable rows). A drag
  of selected text starts on a text node's parent and is left alone unless that parent is one of those elements.

## Kept working

- Drag-to-reorder rows (`draggable="true"`) still start their drag, from the row and from the picture in it.
- A file dropped on the room or the composer is still attached (#2868); drops are not dragstarts.
- Message text stays selectable (user-select untouched).

## Check

docs/browser-checks/render-nodrag-11467.js: Chromium and WebKit, light and dark, 37 checks. Dispatched dragstarts for
each kind of picture, the computed style, a real mouse drag (lone picture: no drag; row by its picture: the row's
drag), text selection and the file drop. Control: without the rule the refusals and the lone-picture mouse drag fail.

## Weakest point

A selected-text drag that starts on a link or an emoji drawn as an image is refused (reasoned in review, not
reproduced). Dragging selected text out of a message is rare; if it matters, the guard can let a drag through when
a selection is under the pointer.
