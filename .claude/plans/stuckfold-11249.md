# stuckfold-11249: when a sign-in fails in first-run setup, the reason is in view

Addresses #11249.

**Finished looks like:** a Claude sign-in fails in first-run setup in a window 1024 by 640, or at phone width, and the sentence that says why is on screen without scrolling.

## The fault
The failure box is drawn under the Claude row, inside the wizard's scrolling body. In a short window only its heading was above the bottom edge. Nothing moved the body.

## The change
The failure branch of `frPaintConnect` now calls `frConnRevealCode()`, the helper that already brings the same box into view when a code is asked for (#8783). It is below the repeat-paint return, so it never runs on a repeat of the one-second poll.

An old failure stays on record, and coming back to the step draws it again (`frConnResume`). That path does not reveal: the person came to choose a model, and the page would jump away from its heading on every visit (found in review round 1, measured at 206 px on a phone). They see the box's heading there, as before this change.

## Decisions
- **The existing helper, not a new one.** With no code field on screen it only does `scrollIntoView({ block: 'nearest' })` on the box: nothing moves when the box already fits, and a box taller than the body lines up by its top, where the reason is. Its name says "code"; its comment now names both uses. Renaming it would touch five tests for no change a person sees.
- **It also moves a little at 1280 by 720** (59 px), where the reason was already in view but the rest of the box was not. The step's heading stays on screen, unless Claude's own screen text is shown in the box, which makes it taller.
- **Design shot:** `firstrun-claude-stuck-11159` scrolled the box into view by hand, which is how this was missed. That line is gone, so the picture is what a person gets.
- **Rejected:** making the failure box come first, or shrinking the text above it. Larger changes to the step's design for the same result.

## Not in this change
- "A connection attempt was interrupted" (the board closed mid sign-in) is drawn in the same box and is not revealed. Not measured.
- The other providers' own sign-in messages on this step. Not looked at.

## Weakest part
If the person has scrolled down to another provider while Claude's sign-in is failing, the page moves back up to the failure, once. Chosen on purpose: they started that sign-in and it needs them.

## Checks
- `server.connect.test.js`: one reveal for a failure, none on a repeat poll, one more for a different reason, none for an old failure met on arriving.
- `docs/browser-checks/render-connect-linux-stuck-5449.js` arm 5, Chromium and WebKit, at 1024x640 and 390x844: 30 of 30. The same check on the page without the fix fails the four "in view" arms and nothing else.
- A throwaway board made from the served 0.8.62 file, a stand-in sign-in that closes by itself, before and after with this branch's page:

| Window | Reason in view before | after |
|---|---|---|
| 1280 by 860 | yes | yes, nothing moved |
| 1280 by 720 | yes | yes |
| 1024 by 640 | no | yes |
| 390 by 844 | no | yes |
