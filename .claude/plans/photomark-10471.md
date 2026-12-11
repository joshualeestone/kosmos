# photomark-10471: mark part of an attached photo on the iPhone (kosmos#10471, slice 3 of kosmos#10452)

The call, posted on the card (comment 7513339356): a "Mark" action on an attached photo in the iPhone composer draws
red freehand marks over the photo; Done uploads a marked JPEG as a second attachment beside the unchanged original.
The board ties the two by one upload header and names them to the agent in one bracket.

## Board half (this commit)
- `engine/attachments.js`: `marksFor(header, scope, owner)` returns the original's id only when it is an image of the
  same agent or project (case folded; 24 hex exactly); else null, and the upload is a plain file, never refused.
  `finish` keeps `marks` on the record. `wireNote` names a marked copy and its original in one bracket, marked first,
  the original not named again; a marked copy sent without its original names the original by its name and says it
  is not attached. `namedFile` is the old per-file head (the smaller copy first), unchanged.
- `server.js`: the upload route reads `x-attachment-marks` and passes the checked id to the store.
- Test `server.attachment-marks-10471.test.js`: the link kept or not for every case (bad id, nothing stored, another
  project, not an image, empty, extra characters, upper case, no header); the note in three orders, alone, and the
  control. Seven mutants, all red. Every attachment test (212) green.

## iPhone half (built)
- The composer's attached-photo chip gets Mark: a full-screen PencilKit canvas over the photo (red marker; Undo,
  Clear, Cancel, Done). Done renders photo plus marks to a JPEG, longest side at most 1600 (so no smaller copy is
  made of it), named `<name> (marked).jpg`, uploaded with `X-Attachment-Marks: <original id>`.

## Rejected
- Text tags and pins (words are the caption, slice 2, #10470); sending only the marked copy; telling them apart by
  file name alone.

## Weakest premise
That freehand marks at fit-to-screen size are precise enough to say "this part"; a zoomable canvas if not.

## Found in flight
- My first helper was named `headOf`, which the module already had (an image's first bytes): the later declaration
  replaced it everywhere and six existing tests went red with "unknown type" while my new test passed. Renamed.

## iPhone half, as built
- `BoardLogic`: `markedName`, `withMarks` (only an attachment id is sent), `markedJPEG` (photo plus marks, longest side
  at most 1600, never enlarged). Nine checks in LogicTests/main.swift; dropping the marks from the JPEG turns one red.
- `ChatFiles.swift`: Mark above Remove on the waiting-photo sheet (both the chat and the room); `MarkSheet` is a full
  screen PencilKit canvas sized to the photo's fitted rect, a fixed red pen in either theme, Undo, Clear, Cancel, Done
  (off until something is drawn). Done draws the marks at the photo's pixel scale and adds the copy with the marks
  header through the same attach path a photo takes; the sheet closes.
- The marked copy is drawn on the composer's own 1600 px copy (the phone's original is gone once the Mac has it), so
  it is never larger than that.
- Simulator build green; all 30 LogicTests runners green.

## Decided in review 1 (Opus)
- BLOCKER fixed: Mark is offered on every waiting picture, a marked copy included, and a copy of a copy hid the real
  photo from the agent's note (C1 called "unmarked"). `marksFor` now links a copy of a copy to the photo itself, and
  `wireNote` never takes a copy as an original (a record that links copy to copy still names the photo once).
- Two copies of one photo name it once: the second says "another marked copy of the original named above".
- Turning the phone (or the line under the canvas appearing) resized the canvas and left the marks in old
  coordinates: `MarkCanvasView` scales its drawing with its size.
- The Mark sheet no longer dismisses its presenter in the same step: the preview closes in the cover's onDismiss.
- VoiceOver: the canvas allows direct interaction. Clear is one undoable step; the canvas's undo actions are removed
  when the sheet goes.
- Tests added: agent scope; the same owner name in the other scope; another agent; the chain in three orders; a
  legacy copy-to-copy record; `marks` absent from the row; `Board.withMarks(URLRequest?, String?)` (the chat and the
  room share it); `Board.markFit`; the chat's attach sending the header (a mutant dropping it is red).
- Not tested here: the room's call site (RoomStore is compiled only into the sweep runner; it calls the same tested
  helper), the PencilKit coordinate mapping (needs a device or a UI test), the rotation scaling.

## Decided in review 2 (Sonnet)
- MAJOR fixed: the canvas is a scroll view, and a scroll moved the marks off the photo (and `bounds.origin` is the
  scroll offset, so the export was shifted too). Scrolling and bounce are off; the marks render from origin zero.
- `drawnAt` is set before the drawing, so a layout the setter starts cannot scale twice; a rescale drops the undo
  steps (they were in the old size). A system undo or redo refreshes Done. Done works once.
- The board keeps the link only when the upload is itself a picture.
- The control is a literal (it was derived from the output under test). A copy whose photo is gone is still named as
  a marked copy, without the "copy of" clause.
- Its probe: 3000 generated plain lists, old and new wireNote byte-identical; 20000 mixed lists, nothing dropped,
  doubled or thrown.
- Not done: a holder for the canvas (a throwaway canvas per init is harmless); the preview's decode on each body pass
  is as it was before this card.

## Decided in review 3 (Opus)
- MAJOR fixed: the canvas used the window's undo manager, which also holds the composer's typing, so a rescale's
  removal could leave Undo enabled over the draft behind the sheet. `MarkCanvasView` has its own `UndoManager`
  (`override var undoManager`); the rescale, the sheet going, and the undo and redo observers use only that one.
  Whether PencilKit records its strokes through the override is to be checked on a device.
- Undo is enabled from that manager's `canUndo`, so a Clear can be taken back from the screen.
- The failure line is always laid out (shown by opacity), so it never resizes the canvas.
- Wording: "to show which part they mean" (the agent's note) and "Draw on the photo to show which part you mean"
  (the hint): a photo may come with no question at all.

## Decided in review 4 (Sonnet)
- Its MAJOR could not be settled without a device: whether PencilKit records strokes through the overridden
  `undoManager`, and whether `canUndo` is true when the delegate is told. Made true either way: Undo is enabled while
  there is a mark or a step, and `undoStep()` takes the canvas's own step when there is one, else the last stroke. The
  state is read once more on the next turn of the main queue.
- Clear's undo registers its redo. The failure line is one line at any text size (scaled down), so its height is
  fixed.
- On a device, still to be seen: a stroke then Undo removes it; Clear then Undo restores; turning the phone keeps the
  marks on the photo.

## Decided in review 5 (Opus)
- MAJOR fixed: the mixed Undo of review 4 lost a mark if PencilKit keeps stroke steps elsewhere (draw A, Clear, draw B,
  Undo: B went and A came back). Undo and Clear now use the canvas's own history, `Board.MarkHistory` (tested in
  LogicTests: that sequence, its second and third Undo, a resize after Clear, forget). A stroke counts when the
  delegate shows one more stroke than the history holds; a change the canvas made itself is never counted. PencilKit's
  own steps go to a private manager nothing reads (and it is emptied after every change the canvas makes), so a shake
  reaches neither the draft nor a stale drawing. The undo of a Clear has no Redo button, as before.
- A resize rescales every kept drawing, an empty one after Clear included.
- The failure line keeps its room with a hidden copy, at its full size and wrapped; VoiceOver is told when it shows.
- Remaining device checks: strokes are counted by the delegate one by one; Undo after each; turning the phone.

## Decided in review 6 (Sonnet)
- MAJOR fixed: a stroke the delegate had not reported yet was wiped by a resize (the canvas was set from the history)
  and never counted; Clear and Undo had the same race. Every change the canvas makes itself first counts the strokes
  on the canvas the history lacks, one step each (`MarkHistory.catchUp`, tested: two strokes told together or late are
  two steps, never counted twice; a mutant counting them as one is red).
- A failure is announced every time (Try again included), at the failure itself.
- Accepted: a stroke in progress while the phone turns is probably cancelled by the resize; the person sees it go.

## Decided in review 7 (Opus): ready for a PR, no BLOCKER or MAJOR
- The catch-up is bounded by construction (a short prefix still returns: tested), and counts from what the history
  holds (tested from a held drawing; a mutant counting from the start is red).
- PencilKit's own undo steps are never kept (registration disabled). If anything else still takes a stroke away, the
  canvas's drawing becomes the current state, so the history never holds a stroke the person no longer sees.
- The failure announcement is posted on the next turn, so the button's speech does not cut it off.
- Device checks (for whoever runs it on an iPhone): each stroke is one Undo; draw, Clear, Undo restores; turning the
  phone mid-drawing keeps the marks on the photo; a shake, a three-finger undo or Cmd-Z changes nothing; VoiceOver
  speaks the failure on Done and on a retry; no "Modifying state during view update" in the console.

## Review 8 (Sonnet): ready, no BLOCKER or MAJOR
Three NITs recorded, not done (the eighth round): a high-priority announcement; the fewer-strokes branch is not in a
pure tested method; no test for strokes below the held count.

## Rebased onto main 12-11 (after #10470's captions), and review 9 (opus)
- The rebase met #10470 in two files. engine/attachments.js: the branch's wireNote keeps main's captionNote on every
  bracket. ios/Kosmos/ChatFiles.swift: the AttachedPreview sheet holds both the caption field (main) and Mark (this
  branch), caption first; both callers (ChatView, RoomView) pass both.
- Review 9 WARNING: in the pair bracket the copy's caption came after the original's, so both read as the original's.
  Now each file's words sit beside it and say whose they are ("caption for the marked copy" before the original is
  named, "caption for the original" after it); single brackets keep "this file". Arms: both captions, only the
  original's, a second copy's, a copy whose original is not attached, a plain file. Mutant (old order) red.
- After the rebase: the seven attachment test files, 147 tests, pass; all 30 ios/LogicTests runners exit 0 on this
  tree. The simulator build is CI's (no simulator on the fleet Mac); the earlier "Simulator build green" was measured
  before the caption field shared this sheet.
- Left as NITs: Mark offered at the file limit (the attach then refuses with the limit line); the epoch read at Done
  rather than at open (the sheet closes when the file leaves); a marked copy named by its file, not namedFile; old
  copy-to-copy records; MarkHistory.forget() used only by its check.
