# dmpinrace-11146: the iPhone current-decision strip's race rules as pure functions, and VoiceOver focus that waits for its button (kosmos#11146)

Stacked on dmpin-ios-11129 (#11129), which adds the strip. It merges after that branch and is rebased onto main then.

## Why
The last review round of #11129 left two warnings:
1. ChatView decided the strip's race rules itself, so the logic suite (which does not compile views) could only count source lines. A reordered guard would still pass.
2. VoiceOver's focus moved to Undo, and back to Unpin, with `DispatchQueue.main.async`, assuming the button is drawn one turn later. Focus set on a button that is not there is dropped.

## Change
1. BoardLogic gains four pure functions, and ChatView applies them for the four rules below. It still keeps three small checks inline: the whole-message answer's own key, and undoUnpin clearing its own busy mark and its own Undo.
   - `dmPinApply`: whether an arriving pin replaces the shown one, closes the strip, or ends a waiting Undo (unless that Undo's own re-pin is on its way);
   - `dmUnpinOffersUndo`: the Undo is offered only on an empty strip or on the pin taken off;
   - `dmUndoDeadline`: when an Undo's timer fires, it is gone, waits or expires;
   - `dmPinAnswerApplies`: an answer counts only under the epoch and generation it was asked under.
2. Focus: each button's drawn copies are counted (`pinDrawn`, kept by onAppear and onDisappear), so the order of an old copy's disappear and a new copy's appear does not matter. A request (`wantPinFocus`) stands for `Board.dmPinFocusWindow` (1 s). A copy already drawn takes focus shortly after (`Board.dmPinFocusSet`, 0.05 s), and every copy that appears while the request stands takes it again. That matters because the strip's re-measure after an Unpin or Undo can swap its plain lines for a scroll view, or back, and rebuild the button. A request stands for its whole window even once used, so a person who moves VoiceOver away within that second is brought back if the button is rebuilt; that is the price of covering the rebuild. It is dropped when its window ends, and resetPin drops it at once. Each request, and each copy that appears while one stands, clears the focus first, so a value it already held (an earlier Undo's, or the copy being rebuilt) still moves it. The 1 s window is judged, not measured.
   Rejected: always drawing the strip in a scroll view, so the button is never rebuilt. It would change #11129's layout (the first-frame height fix chose plain lines until measured), and that cannot be looked at here without a simulator.

## Measured
- Typecheck: all 97 app sources, 0 errors.
- Logic suite against main's page: 3,358/3,358 at the last review round's head. Room suite: 1,445/1,445.
- Four mutants on a scratch copy each fail exactly their own check: the Undo-busy exception removed; the Undo offered on a same-message pin; the deadline never waiting; the generation not compared.
- Two more mutants fail exactly their own check: an unchanged pin no longer ending a waiting Undo, and ChatView testing `changed` before ending the Undo.
- Five more fail the wiring checks: a focus binding deleted, `expireUndo`'s arms swapped, pinShown's guard dropped, its clear moved below the set, and its appear hook moved to another view . Every mutant ran in a scratch copy, which was restored afterwards.

## Not done, and why
- A copy rebuilt while a request stands clears focus and sets it again, so VoiceOver may announce the button twice. Not measured.
- The focus half rests on source-text checks of whole function bodies and both buttons' modifiers. Focus is set `Board.dmPinFocusSet` (0.05 s, judged) after its clear, so the two do not reach SwiftUI as one unchanged value. Mutants that drop pinShown's guard, move its clear below the set, delete a binding, or move the appear hook to another view each fail that check, but nothing runs the focus itself. Whether focus lands is the VoiceOver check this card keeps for CI's Macs.
- Whether the VoiceOver announcement posted just before the focus move is cut short is not measured here. It needs VoiceOver on a device or on CI's hosted Macs, so the card keeps that part.
- The round's NITs stay as #11129 left them: a second Pin while one is on its way gives no feedback; a pin refusal replaces any line under the composer, as a delete refusal does; a kept copy's pin stays above a refused first read; and the "pinned by" contrast is for the design review.
