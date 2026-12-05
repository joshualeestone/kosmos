# heldswitch2-10026: the iPhone Updates screen says when the board does not update its install (kosmos#10026, slice 2 of 2)

Slice 1 (#10038, merged 2026-12-05) made the board answer `heldHere`, a sentence, on GET and PUT `/api/autoupdate` when
it does not update the install it runs from, and made the web page show it in place of "New versions install
themselves". The iPhone screen still shows the false caption. This slice is that screen.

## Change
- `ios/Kosmos/UpdatesLogic.swift`: `Updates.autoHeld(status:data:)` reads the answer as `.said(sentence)`, `.none` or
  `.unknown`; `heldAfter(_:had:)` is what the screen keeps; `autoCaption(_:held:)` is the line under the switch.
- `ios/Kosmos/UpdatesView.swift`: one more piece of state, `autoHeld`, set from the read and from a saved answer,
  cleared when the screen changes computer. Both captions (with the switch, and without it) use `autoCaption`.
- `ios/LogicTests/updates/main.swift`: seven checks.

## The rule, the same as the page's autoPaint
- A readable answer with a sentence: the sentence takes the hint's place. The switch stays, shown as saved.
- A readable answer without one (or an empty one, or one that is not text): the hint.
- No readable answer (no connection, a refusal, not JSON): the caption stays as the last readable answer left it. A
  failed read on such a board must never put the false hint back. Before the first readable answer there is no
  sentence to keep, so the hint shows, as on the page.
- A setting the board could not read (`ok: false`) is still a readable answer, so its sentence counts, as on the page.

One corner where the phone is the stricter of the two: a save the board answers 200 with a body that is not JSON. The
page paints that as an empty answer and takes the sentence away; the phone keeps the sentence (it could not read the
answer). Kept: the board never answers so today, and of the two mistakes, the false hint back is the worse one.

## Review round 1 (opus)
- WARNING fixed: server.js's comment still said the iPhone screen does not read heldHere.
- NIT fixed: a check pins the page's two heldHere lines, so the page cannot change its rule with this suite green.
- NIT noted above: the 200-not-JSON save corner.
- NIT kept: the sample board has no held answer (the weakest premise below).

## Review round 2 (sonnet)
- WARNING fixed: the "never the false hint back" wording said more than the behaviour before a first readable answer;
  the comment and this plan now say so, and a check pins it.
- WARNING fixed: a check pins the 200-not-JSON save corner.
- NIT fixed: the state comment says the sentence is kept across unreadable answers.
- NIT kept: one applyHeld function in place of two (the two read clearly at both call sites).
- NIT kept: the page pins fail with their own description, which names the page rule.

## Rejected
- A new case in `Updates.Auto`. The hold is not a state of the switch: on, off and "unread" each exist with and
  without it, so it would double the cases and every place that matches on them.
- Hiding the switch on such a board. Slice 1 decided against it for the page (the person could not see what is
  saved), and the two surfaces should agree.
- A UI test with a held sample board. The sample board's answer is fixed text in the app; a second sample for one
  caption is more machinery than the caption. The logic tests cover the rule; the screen's two lines are one call.

## Not waiting for heldlook-9577 after all
Slice 1's plan said this slice waits for that branch (#10037, still open), which edits the same screen. Checked
2026-12-05: the two merge with no conflict in either order (git merge-tree), and they touch different symbols. Whichever
merges second is probed on the other by the merge pool, which is where a clean merge that does not compile would show.

## Weakest premise
That the screen compiles and reads right on a phone. The logic is tested; the view change is two call sites and one
state variable, checked by the simulator build only. Nobody has looked at it on a held board from a phone.

## Done when
On a phone, the Updates screen of a board that does not update its install shows the board's sentence under the
switch. Measured means a person or a UI run saw it; until then this is mechanism built.
