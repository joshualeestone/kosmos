# #9673: the Delete key outside a text box leaves another computer (Mac app)

Josh, 2026-12-01 20:42 CST: in the Mac app, showing the Mini through Kosmos+, pressing Delete outside a text box
"kicks me out of your connection and back to my laptop agents". Claimed for April by Splinter at 20:43.

## Cause (measured 12-01 21:07, ~/.cache/claude-handoffs/t9673b.log)
WebKit's Backspace (the Mac keyboard's Delete key, keyCode 51) outside an editable element goes Back in a WKWebView.
Showing another computer is a navigation, so Back loaded this computer's board. Forward Delete (fn-Delete, keyCode 117)
never navigated. A build without the fix prints `backspace:left`; the fixed build `backspace:stayed`.

## Change
1. native-app/main.swift, `decidePolicyFor navigationAction`: the FIRST statement refuses a main-frame `.backForward`
   navigation (logged). Premise: the app never goes back or forward on purpose (no goBack/goForward/go(to:) outside the
   selftest; the page never calls history.back/forward/go). Leaving another computer stays View > Back to This
   Computer (Cmd-Shift-H), which is a load, not a back navigation.
2. `--kosmos-app-backspace-selftest`: the real web view and delegate off screen; page A, then the PAGE goes to B (so Back
   has an entry; loadHTMLString left none and made run 1 vacuous); Backspace and forward Delete with nothing focused
   must stay on B; Backspace in a text field must still delete (control). Exit 4 with no back history, 3 on a timeout.
3. tools/build-kosmos-bundle.sh runs it beside the other window-server gates and compares the four lines to a table.
4. native-app.backspace-9673.test.js pins the refusal's position, its premise, the selftest's arms and the build's
   table. Mutants (fix removed; a page history.back; the build's compare disabled) each turn it red.

## Card ask 3 (other stray keys), checked by reading
- Delete on a selected list item: the page has no Delete/Backspace key handler anywhere (web/index.html), so it does
  nothing; nothing is deleted by a key.
- Escape: every handler closes the open in-page panel, menu or dialog; none navigates or leaves the computer.
- Cmd-W: Window > Close, the same path as the red button (windowShouldClose). In stay-running mode it hides the window
  with the page untouched, so the other computer is still showing when it comes back; in quit mode it asks to quit.
  The page's sheets are HTML, not AppKit sheets, so Cmd-W cannot close "the sheet". Left alone: changing it would give
  the keyboard a different meaning from the red button (a decision recorded in main.swift at the menu).

## Decided
- Refuse every main-frame back/forward, not just one key: WebKit offers no supported switch for Backspace-goes-back in a
  WKWebView, and the two-finger swipe (allowsBackForwardNavigationGestures is never set, so it is off today) and any future key binding would
  take the same path. Rejected: catching keyCode 51 in keyDown (misses other routes, and must re-implement "is a text
  field focused" correctly for contenteditable, IME and shadow roots).
- Subframes are not touched (a frame's own history is the frame's business, and it cannot leave the computer).

## Weakest premise
That nothing will ever want Back on purpose. If a Back control is added, it must call a load, or this refusal cancels
it; the source test fails first in the app and in this repo's page. It cannot see pages the window shows that this
repo does not ship: the Kosmos+ sign-in site, a checkout hand-off kept in the app, and another computer's board (which
may be an older index.html). A `history.back()` or "Go back" link there is now refused with only a log line
(`#9673: refused a back/forward navigation`). Accepted: none of them is known to use one, and leaving any of them is
a deliberate app control (Back to This Computer, the switcher).

## Review round 1 (2026-12-01)
- The selftest's `delete:` arm cannot discriminate (forward Delete never navigated) and there is no forward arm: a
  forward entry exists only after a Back, which the refusal cancels, so the app never has one. Said in the selftest's
  header; only `backspace:` discriminates. Comments no longer say Delete goes Back.
- The block moved above the #1032 file-picker comment it had split from its hatch. Its temp folder is removed on every
  exit the selftest takes itself (exit() runs no defer); the build's alarm (40 s then, 60 s since round 3) kills it with no cleanup, as for
  its siblings. The build keeps its stderr apart and prints it on a failure. The source test asserts
  the selftest's end marker and widened its premise patterns (unqualified goBack, history['back']).

## Review round 2 (2026-12-01)
- The refusal's log line names where Back would have gone (urlForLog, never the token), for a field report.
- main.swift's premise scan also catches JS history calls embedded in Swift strings.
- Deferred: the gate skips on a box with no console session, like every sibling window-server gate (loud SKIPPED;
  the source test still pins the shape). The plan file name follows this repo's branch-name pattern.

## Review round 3 (2026-12-01, opus, blind)
- W: `backspace:stayed` could also mean the key never reached WebKit's go-back. FIXED: a CONTROL arm presses Backspace
  with the refusal switched off (`AppDelegate.allowBackForwardForSelftest`, set only there, the source test counts it)
  and must print `backspace-control:left`; the build's table has the line.
- W: only `web.url` was checked after the refused Back, while reload and recovery read `backForwardList.currentItem`.
  FIXED: `back-cursor:B` in the table.
- N: worst-case waits could pass the build's 40 s alarm. FIXED: 60 s.
- N: the premise scans missed the `goBack:` selector string and the Navigation API (`navigation.back()` and kin).
  FIXED. Mutants for all four new guards each turn the source test red.

## Review round 4 (2026-12-01, sonnet, blind): converged, no BLOCKER or WARNING
- N: the switch's declaration was not pinned (`: Bool = true` would pass). FIXED: declared-off pinned, and every
  assignment form is listed (`true` once, `false` twice).
- N: round 1's note named the old 40 s alarm. FIXED.
- N: `press` waits a fixed 1 s. DEFERRED: the control arm uses the same wait, so a slow box fails the build loudly.
- N: an alarm kill leaves the temp folder. DEFERRED: as stated in round 1; a glob delete in the build could remove a
  concurrent run's folder.
- N: the console-session skip. DEFERRED: the same as every sibling window-server gate, and stated loudly.

## Not measured
The selftest uses local file pages, not a real Kosmos+ remote page. Josh's own laptop is the real check after release.
