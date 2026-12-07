---
pre_challenge: true
method: challenge-loop
branch: redo-8909
diff_hash: b2b35dcb9b852e6372192db12f15596b14a21bd8a12da9a3b9295567ff83f1d0
validation: on bc04c38305 (and its served-identical parents): server.board-page-connect-8909, web.sw-connect-8909, tools.win-launcher-workers-8909 and server.avatars-bundle-9672 pass; the page checks render-avatar-bundle-9672, render-allagents-4812 and render-otheraccounts-6178 pass (run alone through the machine queue, "ran:" names all three); a mutant page without its https gates FAILS control A in chromium and webkit. Homer, Windows side: web.sw-connect-8909 6/6, tools.win-launcher-workers-8909 2/2, tools.win-launcher-native 30/30. The whole suite runs in CI on the pull request.
subdir_audit: passed
timestamp: 2026-12-07T15:28:19Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes, at iteration 4 (nothing in the new code or wording; two NITs on restored #10048 text, not taken).
**Total findings:** 2 WARNINGs, 10 NITs. **Fixed:** 2 WARNINGs, 8 NITs | **Deferred:** 2 NITs.

A hand-built branch (a revert, a cherry-pick, then review fixes), reviewed by one blind reviewer per round, read-only,
alternating Opus and Sonnet. Details per round are on kosmos#8909 (comments 7485419196 and 7485588498).

#### Iteration 1 (Opus, the four finding commits on b864cc291a)

- [WARNING] control A could not fail: the sandbox board is not signed in to Kosmos+, so the 127.0.0.1 window never had
  a list of computers and never tried one. FIXED in 03bbfe6640: control A is handed the laptop page's list, an armed
  check asserts it. Measured: a mutant page with its three https gates and the address match removed FAILS control A
  in both engines (refused agent1s, mortals, pizzarama); the old "asks no other computer" arm stayed green with 0
  requests on that mutant, which is the finding.
- [NIT] the stand-in forwards only what it does not answer itself. FIXED.
- [NIT] "never holds more than that" beside the decode loop. FIXED: "decodes no more than that".
- [NIT] the source pin's comment stripper cannot see a // or /* inside a string or regex, or self['fetch']. FIXED as a
  stated limit in the test's comment; none of those shapes is in the block.

#### Iteration 2 (Sonnet, the whole branch at 03bbfe6640, with the sweep Baron asked for)

- No BLOCKER or WARNING. The policy is set first for every request, lifted only on the page reply when the request came
  through the tunnel (no-store); routes with their own CSP keep theirs. Sweep of web/index.html and web/sw.js: no
  WebSocket, EventSource, XMLHttpRequest, sendBeacon, ping= or worker; every fetch same-origin except oaReadOne, which
  runs only over https; sw.js leaves other origins alone.
- [NIT] x2 two comments said the lift covers more than the page. FIXED in 08f7403f50 (comments only).

#### Iteration 3 (Opus, 08f7403f50)

- No BLOCKER or WARNING: comment-only proven (acorn token streams identical in server.js and web/sw.js, with a control
  that reads a one-character change as different); every rewritten sentence checked against the code.
- [NIT] x3 wording. FIXED in bc04c38305 (comments only, same token check).

#### Iteration 4 (Sonnet, bc04c38305)

- Nothing in the new wording. [NIT] x2 on restored #10048 text (server.js "Review 2: on EVERY response" is a fragment;
  "so the page loses the policy" could say why more plainly). DEFERRED: restored text, true as written.
