# interruptfold-11253: when connecting Claude was interrupted, why is in view the first time it is met

Addresses #11253. Built on stuckfold-11249 (PR #11251); opened only once that is in main.

**Finished looks like:** Kosmos was closed in the middle of connecting Claude. The person opens first-run setup in a window 1024 by 640, or at phone width, and the sentence that says what happened is on screen without scrolling. The same interruption never moves the page a second time.

## The fault
The interrupted box is drawn in the same place as the failure box of #11249, under the Claude row. Sub-Zero measured it on 0.8.62: the explanation is cut off at 1024 by 640 and hidden at 390 by 844, on the step and on coming back to it.

## The change
- **`engine/connect.js`:** the public answer for an interrupted connection carries `interruptedAt`, the dead flow's last write. It does not change once the process is gone, so it names the interruption. Every other phase answers null.
- **`web/index.html`:** the interrupted branch of `frPaintConnect` calls the existing `frConnRevealCode()` when `frInterruptionIsNews(interruptedAt)` says this one has not been shown. The last one shown is kept in localStorage, so a reload or a second window does not move the page again. Where storage refuses, the page remembers it until it is closed. An interruption with no date (not something the board writes) counts as one and the same.
- **Not while another provider's form is open** (`frMayMoveToClaude`). The board's answer can come late, or on the poll, when the person is already typing a Gemini or Grok key or reading why one was refused; the page then stays where it is. Claude's own install question does not count. Nor does the page count an interruption as shown while setup is closed: the poll outlives it. The question is asked first, so the interruption is not remembered as shown and is brought into view the next time the step is met. Found by Raiden's outside read of PR #11322.
- **The form is held where it is when Claude's box is redrawn above it** (`frHoldOpenForm`). Not scrolling was not enough: the box grows above the form and the visible area gets shorter, so a field low on the page went out of view with nobody scrolling. Linux CI found it; on this Mac it also happens in WebKit and Chromium, with their own place-keeping on, once the field is low. It is used at the seven places where the page redraws the box on its own, and only then: what is left of the slide is undone, so a browser that held the place itself gets no second move, and the field in use or a reason on screen is brought fully back if that paint took it out, or into the fade at the bottom edge when it was clear of it. With the form off screen, or none open, it only paints, because holding it would move what the person is reading.
- The comment on `frConnRevealCode` said a tall box lines up by its top. From below it lines up by its bottom edge (Raiden's outside read of #11251). Comment only.

## Decisions
- **On arriving too, unlike #11249.** Liu Kang's ruling (2026-12-16): the person has not seen this interruption yet, so it is news to them. It is also the usual way to meet it, because Kosmos was closed.
- **By the open form, not by the cursor.** Raiden's suggested line asked whether the cursor is in a form. Safari gives a pressed button no focus, so after a refused key the cursor is nowhere. Every failed try leaves its form open, so the form answers both cases.
- **Dated by the board, not counted by the page.** The page cannot tell two interruptions apart: the sentences are the same.
- **One remembered value, not a list.** Only the newest interruption is ever on record.

## Weakest part
The interruption counts as shown when it is drawn, not when it is read. Somebody who closes the window in that moment does not get the movement again; the title and Start again are still in view, as today.

A form somebody left open also holds the movement back on a later visit, until it is closed.

## Not in this change
- A Claude sign-in that FAILS on the poll (#11249, already in main) still moves the page when another provider's form is open. Same shape, told to Liu Kang.
- The other providers' failure messages (#11254, Sub-Zero).

## Checks
- `server.connect.test.js`: once per interruption, arriving or not; remembered past a reload, and for the page when storage refuses; the board gives the same date on every look and none for a failure.
- `docs/browser-checks/render-connect-linux-stuck-5449.js` arm 6, Chromium and WebKit, 1024x640 and 390x844, through the page's own arrival path. With the call taken out, the "first time" and "new interruption" arms fail. With the page moving every time, the "not again" arms fail.
- The same check, arm 7: the board's answer held back, a Gemini or Grok key half typed or just refused, both sizes and engines. With the guard off, the page moves off it in 7 of the 8 cases per engine (the control); at 1024x640 Gemini's key field is near enough to stay in view.
- Arm 7 also, with the field or the reason at the bottom edge and the browser's own holding off: in view after the box grows, put when it goes away (a real recheck), the cursor still in its field, and a person who scrolled to the top left there. Control: the holding off, and the form goes out of view.
- Arm 7b: the same for a poll that paints, ten polls with no answer, a finished connection and a failed recheck, with a control for the first three.
- `server.connect.test.js`: with another provider's form open, or setup closed, nothing moves, and the interruption is still news afterwards.
