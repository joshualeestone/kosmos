# pageprobe-8909: see the page's policy refusals inside the Mac app's own window

Card: kosmos#8909 (Homer's), for its redo. Asked by Splinter 2026-12-07 00:30 CST after the 0.8.51 cut failed on
#10048's board policy: the page checks and Mona's sweep run in a plain browser and cannot see the Mac app's board
window, whose web view and #10049 content rules differ from a browser's.

## Finished looks like

One command loads a board in the board window's real web view, offscreen, and prints every refusal the page's own
security policy reports there; a control shows it prints refusals when a page makes a refused connect and none when
the page has no policy.

## Change

- `native-app/main.swift`:
  - `runPageProbe`: `AppDelegate.makeWebView` (the board window's own web view, delegate and scripts), a listener for
    `securitypolicyviolation` injected at document start in every frame, the board named on the delegate and its
    page loaded at once (as loadBoard does, so the #10049 rules hold for the page's loads), one refusal line each, a
    count per page, and whether the #10049 rules were on the window.
  - `--kosmos-app-page-probe-board-selftest <seconds> <address> [<address> ...]`: the probe, for a throwaway board. It
    needs AGENT_WORKFORCE_DATA set to that board's data folder, and every address on the first address's origin.
    Every address it prints is its origin and path only, never its query, fragment or user info (a token or password
    can ride there).
  - `--kosmos-app-page-probe-selftest`: the control. One page (a fetch and a WebSocket to another site) served once
    under `connect-src 'self'`, once with no policy.
- `native-app.pageprobe-8909.test.js`: pins what makes the probe the app's window and not a lookalike.

## Measured (2026-12-07, this Mac, swiftc -Onone, offscreen)

- Selftest: all good. Under the policy, 2 refusals (connect-src, the fetch and the WebSocket, each naming
  probe-elsewhere.invalid); with no policy, 0; the #10049 rules were on the window.
- Perturbed (the listener's event name changed, a scratch copy): 2 rows FAIL. The node pin: making the listener main
  frame only turns 1 of 3 red.
- First attempt waited for the #10049 rules before loading: the window stayed on about:blank (the rules refuse the
  board its own first page while the top address is about:blank). The probe now names the board and loads at once,
  as loadBoard does.

## Not done, and why

- Not run against a real throwaway board tonight: Baron's runs have the Mac. That run is the redo's first use.
- Not wired into the bundle build: that changes what a cut runs, so it is the redo's call.
- A service worker's own refusals are not heard (the listener is in documents only).
- Content-rule refusals (#10049) are not policy refusals and raise no event; the probe reports only the page's policy.

## Weakest premise

That `securitypolicyviolation` fires for every refusal WebKit makes under this policy (it did for fetch and
WebSocket; images, frames and EventSource are not in the control).

## Rejected

- A plain WKWebView: it would not carry the app's delegate, scripts or content rules, which are the reason to look
  in the app at all.
- Reading Safari's Web Inspector console from a script: it needs a person at the screen; that stays the by-hand
  route on the card.

## Review round 1 (Sonnet, whole branch, after the rebase onto main 99a57d977c)

- [BLOCKER] The plan said nothing after a `?` is printed; the code printed whole addresses, hiding only values whose
  name looked like a credential (a bare query, `sid=`, a fragment, user info and percent-encoded names all printed).
  FIXED: both the summary line and the refusal lines print origin and path only. Selftest row: its late fetch carries
  `?token=SELFTESTSECRET#frag` and no printed line may contain either; with the old hiding put back (a copy), that row
  FAILS. Pinned in the source test.
- [WARNING] A cancelled or slow navigation could read as 0 refusals, because the readiness check could pass on the
  previous page. FIXED: the old page's marker is cleared before each load, and a page counts only when a new
  document at the address asked for is complete. Addresses on another origin than the first are refused (the window
  sends those to the browser). Pinned; not exercised live (no selftest page navigates away).
- [WARNING] The offscreen window might be throttled, so later connects (the board polls) could be missed. The probe
  now sets the web view's inactive scheduling policy to none. The selftest gained a connect one second after load,
  which is reported. Weakest premise, stated: with the setting removed (a copy) that row still passes, so on this Mac
  a 1 s timer is not throttled and the setting is a safeguard whose need is NOT measured.
- [WARNING] A window without the #10049 rules said so and still exited 0. FIXED: exit 1. Pinned; removing it turns the
  pin red.
- [WARNING] Report-only policies fire the same event. FIXED: each line starts `enforced` or `report-only` (and prints
  REPORTED instead of REFUSED for the latter); a selftest row checks the control's lines are all enforced.
- [WARNING] Run as the app, a signed-out page could read this computer's own board token. FIXED: the probe refuses
  to run without AGENT_WORKFORCE_DATA; the selftest sets a scratch one. It still shares the app's web data and log.
- [NIT] not taken: user scripts may not reach about:blank or srcdoc frames; a refusal arriving after the next page
  starts is counted on that page; the token still appears in `ps` because it rides in the address.
- [Found by me after the round, in the native-app tests the round did not run] three tests already failed on this
  branch before the round (on main they pass): the #10144 rule that every flag a person runs from a shell is named
  ...selftest (so it gets the installed-bundle warning), and two counts of selftest-only hooks (badgeOrigin and
  browserOpenForSelftest) that the probe adds one each to. FIXED: the flag is now
  `--kosmos-app-page-probe-board-selftest`, so it carries the #10144 warning; the two counts include the probe's
  setter, pinned by its exact line, so a further setter still fails them. All 29 native-app test files and the tree
  guards: 297 tests, 0 fail (run from the repo folder; four of them read main.swift relative to it).

## Review round 2 (Opus, whole branch)

- [WARNING] A page that loaded fine could read as "never finished loading": the address asked for (Swift's
  URLComponents) and where the page landed (location) spell the same address differently with no trailing slash, a
  default port, capitals, percent-encoding or dot segments. FIXED: both are read by the page's own URL parser and
  compared as origin plus path. A page that finished on another path now says so ("finished loading on ..., not on
  ..."), exit 1. Checked in node on all five forms and one real mismatch; pinned.
- [WARNING] Two addresses in a row differing only after # are one document, so the second could never count.
  FIXED: refused up front, exit 2 (measured).
- [WARNING] The browser hand-off line printed a whole address. FIXED: origin and path.
- [NIT] FIXED: the refusal line's address function keeps a relative address's path only, prints only the scheme
  for data:, about:, mailto:, blob: and other non-web schemes, and only the scheme for an address the parser
  rejects. A test pulls the function out of the Swift source and runs it on those inputs; removing the scheme rule
  (a mutation) fails it. Two stale comments fixed.
- [NIT] not taken: the marker clear ignores its error, and the match is by address, not by the navigation web.load
  returned (a sign-in load the delegate starts could be counted); AGENT_WORKFORCE_DATA is checked only for being set,
  not for being a throwaway folder; the scheduling setting is changed after the web view is made, and its need is
  still unmeasured (round 1). Each is said here so the staging check reads the probe's output with them in mind.

## Review round 3 (Sonnet, the round-2 commit), with Angel's blind round of 09:39 on the same tree

- Round 3: no BLOCKER or WARNING. Its minors: the "another address" line printed location raw (a data: page would
  print its payload): FIXED, non-web schemes print as the scheme only. Not taken: two addresses differing only by
  host case or an explicit default port after # are not refused up front (they time out and exit 1, loudly); the
  "another address" branch and the same-document refusal are not run end to end by any test (the refusal was run
  once by hand, exit 2).
- [WARNING, Angel] In run mode each finished load runs the reopen logic, which reads and writes the computer the
  app reopens at launch, in the app's saved settings. It could ask the page to reopen a kept computer (moving the
  probe window mid-measurement) or forget it, and run from inside the app bundle it would share the person's
  installed app's settings. FIXED: the probe marks the reopen as already asked before its first load, and refuses
  to run from inside an app bundle (exit 2). Pinned.
- [NIT, Angel] the "never finished loading" line printed the JS error's description, not the whole error (which can
  carry the page's full address). FIXED. Workers' own refusals are not heard either (the listener is on documents);
  the "Not done" line covers service workers, and the same holds for dedicated and shared workers. The selftest's
  scratch data folder is never created (checked), so nothing is left behind.
