# oacheck-fwd: the other-accounts page check sends the tunnel's forwarded headers (#10220)

## Problem
`docs/browser-checks/render-otheraccounts-6178.js` is red on main since #8909 (commit 49744bff2f): 18 passed,
32 failed, both browsers. #8909 makes the board send `connect-src 'self'` on its page and lift it only when the
request came through a forwarder (`cameThroughForwarder`). The check serves the page at
`https://laptop.kosmosplus.com` through a Playwright route that fetches the board on loopback with no forwarded
header, so the page keeps the policy and the browser blocks every read of another computer. It stops the 0.8.50 cut.

## Decision
Change the check, not the board. The real connector sets `x-forwarded-for`, `x-forwarded-proto: https` and
`x-forwarded-host` on every request it forwards (kosmos-relay crates/tunnel proxy.rs 2064-2080 at ca771d45c3, read
by Ice Cream Kitty). The check's route for the Kosmos+ address now sends the same three on every request it passes
to the board.

Rejected: sending one header only on the page request. It would pass, but it is a header picked to make the check
pass, not what the tunnel sends (Splinter's condition, 2026-12-06 08:02).

## Scope
One file: the route in `fresh()` of render-otheraccounts-6178.js. The check's second context (the Mac's own window
on loopback, arm A) is unchanged: it must keep the policy and ask no other computer.

## Proof
- Without the headers, main 479fde8936: 18 passed, 32 failed.
- With them: 50 passed, 0 failed.
- After review 1 the control arm also asserts the Mac's own window keeps the policy: 52 passed, 0 failed.
- Mutants, each run with the check as committed: the board's lift removed (headers still sent), 20 passed, 32 failed;
  the board's policy removed, 50 passed, 2 failed (the two new control assertions).
- After review 3: the forwarded page asserts it carries no connect policy, and the control arm counts policy
  violations in the page and has the same computers list as the other arms: 58 passed, 0 failed.
- A mutant that removes only the first https guard in oaRound leaves the control arm green: the page has two more
  layers (aoOn needs https, and oaEligible needs the page to be this computer's own address). So the arm cannot be
  shown red by a one-line mutant; instead the check itself makes one read by hand from that page and asserts the
  policy stopped it and the counter saw it.
- render-allagents-4812 uses the same harness and is NOT changed: it is green on main with #8909 (the red CI run
  47647122739 lists render-otheraccounts-6178 as its only failure, and the 0.8.50 cut's page layer passed it).

## Weakest premise
The stand-in now matches the header NAMES and shapes the tunnel sends, read from source, not from a live capture.
The live read is on the fleet Mac's real Kosmos+ address after staging installs 0.8.50 (Ice Cream Kitty).

A second one: in the forwarded contexts every board call now reads as a remote one, not only the page. If a route
this page needs is later refused to remote sessions, this check goes red for that reason and not for the connect
policy. That is what a person behind the tunnel would meet too, so the red would be a true one, but its cause would
not be #8909.

## Not in this change
- The service worker's cached page behind a real tunnel (this check blocks service workers).
- Why #10048's CI ran no page-check job.
