# interruptfold-11253: when connecting Claude was interrupted, why is in view the first time it is met

Addresses #11253. Built on stuckfold-11249 (PR #11251); opened only once that is in main.

**Finished looks like:** Kosmos was closed in the middle of connecting Claude. The person opens first-run setup in a window 1024 by 640, or at phone width, and the sentence that says what happened is on screen without scrolling. The same interruption never moves the page a second time.

## The fault
The interrupted box is drawn in the same place as the failure box of #11249, under the Claude row. Sub-Zero measured it on 0.8.62: the explanation is cut off at 1024 by 640 and hidden at 390 by 844, on the step and on coming back to it.

## The change
- **`engine/connect.js`:** the public answer for an interrupted connection carries `interruptedAt`, the dead flow's last write. It does not change once the process is gone, so it names the interruption. Every other phase answers null.
- **`web/index.html`:** the interrupted branch of `frPaintConnect` calls the existing `frConnRevealCode()` when `frInterruptionIsNews(interruptedAt)` says this one has not been shown. The last one shown is kept in localStorage, so a reload or a second window does not move the page again. Where storage refuses, the page remembers it until it is closed. An interruption with no date (not something the board writes) counts as one and the same.
- The comment on `frConnRevealCode` said a tall box lines up by its top. From below it lines up by its bottom edge (Raiden's outside read of #11251). Comment only.

## Decisions
- **On arriving too, unlike #11249.** Liu Kang's ruling (2026-12-16): the person has not seen this interruption yet, so it is news to them. It is also the usual way to meet it, because Kosmos was closed.
- **Dated by the board, not counted by the page.** The page cannot tell two interruptions apart: the sentences are the same.
- **One remembered value, not a list.** Only the newest interruption is ever on record.

## Weakest part
The interruption counts as shown when it is drawn, not when it is read. Somebody who closes the window in that moment does not get the movement again; the title and Start again are still in view, as today.

## Not in this change
The other providers' failure messages (#11254, Sub-Zero).

## Checks
- `server.connect.test.js`: once per interruption, arriving or not; remembered past a reload, and for the page when storage refuses; the board gives the same date on every look and none for a failure.
- `docs/browser-checks/render-connect-linux-stuck-5449.js` arm 6, Chromium and WebKit, 1024x640 and 390x844, through the page's own arrival path. With the call taken out, the "first time" and "new interruption" arms fail. With the page moving every time, the "not again" arms fail.
