# restoredfiles-11014: a room never offers to open a file the restore did not bring back

Card: kosmos#11014 (backup ruling condition 3, #7404).

## What was already there

kosmos#10780 made the board mark a room row's attachment `gone: 'backup' | 'removed'` when its file is missing
(engine/attachments.js withPresence, applied in the room route), and made the web room card (pjAttachmentCard) draw
such a file as a plain span with "This file was not in the backup" / "This file is no longer here".

## The gaps this branch closes

1. **Web, Documents screen, "From this conversation"** (openDocsView): every file was an `<a href target=_blank>`,
   so a missing file opened a broken tab. Now a gone file is a `<span class="pj-doc att-gone">` with its size and the
   same words in the warning ink, as the room card puts them after kind and size, and no href. The list's own click handler (docs-list) is on another element, so nothing else opens it.
2. **iPhone**: `Board.Attachment` had no `gone`. Now parseAttachments reads it (only "backup" or "removed"; anything
   else is a file that is there) and drops its preview (no thumbnail fetch, and RoomView passes no cached one).
   attachmentMeta puts the same words after kind and size on the card, in the warning ink with no line limit.
   `Board.canOpen` is what every open path asks: FileCard is disabled with no button trait or open hint, the post's
   VoiceOver "Open" actions skip such a file, and RoomView.openFile refuses one. In the room the cards are inside one
   VoiceOver element, so `Board.filesSpoken` (the post's "Files: ..." label) says the words after the file's name.
3. **No browser check** covered a restored room: render-restoredfiles-11014.js (gated).

## Decisions

- **The call:** the web words live twice: pjAttachmentCard keeps its inline copy and a new pjGoneWords serves the docs
  list. **Rejected:** one shared function used by both, because five test files lift pjAttachmentCard alone and it
  broke all of them (ReferenceError). The browser check expects the same words from both, and the iOS logic test pins
  pjGoneWords' text in web/index.html, so a drift reds a check.
- **Rejected:** a node source-pin test for the docs list; the browser check drives the real openDocsView with a
  control (pjGoneWords emptied makes the rows links again), which a regex pin cannot.
- **Weakest premise:** that the docs view's conversation files come from the same room route that applies
  withPresence. Measured in source (openDocsView reads `/api/project/<id>/room`, server.js applies withPresence there),
  not on a real restored board.
- **What would change my mind:** another surface that lists room attachments with a link (grep `a.url` near
  `attachments`); it would need the same treatment.

## Tests

- ios/LogicTests/main.swift: gone read, preview dropped, both word sets, no field, only the two words count, canOpen
  (with a control), filesSpoken for a missing and an incomplete file, the page says the same words. Run:
  `bash ios/LogicTests/run.sh` (every check passes; canOpen made to return true fails its check). A file both
  incomplete and missing says only the missing words, on the card and for VoiceOver, as the board's card does.
- iOS app sources typecheck for iOS 16 (swiftc -typecheck), with a planted-error control that fails.
- docs/browser-checks/render-restoredfiles-11014.js: chromium and webkit, desktop and phone, control arm; a mutant that
  ignores gone in the docs list fails 12 checks.
