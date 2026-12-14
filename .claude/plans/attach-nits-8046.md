# attach-nits-8046: Liu Kang's three review nits on #10090

Card: #8046 (slice 3, attach follow-up). Built by Johnny Cage. Built on `attach-8046` (#10090); #10090 merged into
`android-shell-8046` at 24ee4292e4, and this branch is rebased onto it. The PR targets `android-shell-8046`.

## Why a separate branch

Liu Kang reviewed #10090 at 62eb4e39df with no blocker and no should-fix, and named three nits to take "only if quick
and local". A push to #10090 would reset its local full run and its CI, and a CI hold then barred pushes to PR
branches, so #10090 stays as reviewed and the nits come as their own small PR after it merges.

## What finished looks like

1. An accept token with parameters (`image/png;foo=bar`, `text/plain; charset=utf-8`) is read as its bare media type,
   so it is never a filter that matches no file; pinned in FileChooserLogicTest with a control.
2. BoardChromeClient's known limits name the notification tap that loads a new page while a picker is open, with
   both outcomes the code allows (the tap's CLEAR_TOP most likely closes the picker; if not, the pick answers the
   old page), reasoned, not measured.
3. The drift guard's KDoc names what it cannot see: file inputs made in script, an accept set from script, and an
   accept in single quotes.

## Decisions

- Parameters are dropped in `tokens()` (substringBefore ';'), before trimming and aliasing, so every later rule sees
  the bare type. Rejected: refusing such a token as malformed (unfiltered picker), which throws away a type the page
  stated correctly.
- Whether the WebView ever hands over a token with parameters is reasoned, not measured (the HTML spec allows none);
  the strip pins the shell's answer if it does. A quoted comma inside a parameter is not parsed: its stray piece is
  not a media type, so that accept opens the unfiltered picker, which is the safe side.
- The notification-tap case is documented, not fixed: the fix belongs after agents-8046 lands, since that changes
  how a tap loads the page (Liu Kang's review).

## Validation

- Gradle `:app:testDebugUnitTest` through the heavy queue (latest figure in the PR body).
- Control: with the strip removed, only aTokensParametersAreDropped fails. It checks every case and reports every
  miss, so the control shows each case it catches, not only the first. The parameter-only case (`;charset=x`) passes
  either way: it pins the blank being dropped, not the strip; `image/png, ;charset=x` is the case that needs the
  strip to drop that blank. A quoted comma inside a parameter is pinned as the unfiltered picker. (The first control, at 54079f685a, put the lines inside
  another test, where the first failing line hid the second; review round 1 caught that.)

## Status

- [x] the three nits, test, control
- [x] rebased onto android-shell-8046 after #10090 merged (the four commits unchanged, base files untouched)
- [x] challenge-loop rounds 1-2 before the rebase; their proof removed, since its hash no longer matches
- [ ] challenge-loop on the rebased branch (round 3 on), new proof, PR into android-shell-8046, green head to Baron
      Draxum
