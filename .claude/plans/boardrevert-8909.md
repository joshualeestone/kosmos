# boardrevert-8909 (kosmos#8909: the board half of pull request #10048 is taken out again)

## Measured first
- The 0.8.51 cut (2026-12-07 00:12) stopped at step 3b: render-allagents-4812 and render-avatar-bundle-9672 red,
  twice each. Each check alone: green on 6c0ffd51e0 (the tree 0.8.50 shipped from), red on #10048's merged head
  09a72eaa92.
- #10048 has two halves. The board half puts `content-security-policy: connect-src 'self'` on every response a
  board makes on this computer (server.js) and changes web/sw.js. The Windows half filters worker requests in the
  Windows window (tools/windows/KosmosLauncher.cs, the signed Kosmos.exe, two tests) and #10183 was built on it.
- The reverse of the board half applies cleanly to main at 5ad15e3e82 (the owner, Homer, measured it first; so did
  this branch). The reverse of the whole pull request stops at the signed Kosmos.exe.

## In this branch
- `server.js`, `web/sw.js`: exactly the reverse of #10048's changes to them. web/sw.js is byte for byte what
  6c0ffd51e0 has; server.js has no connect policy left.
- `server.board-page-connect-8909.test.js`, `web.sw-connect-8909.test.js`: removed; they test what is taken out.
- `docs/browser-checks/render-otheraccounts-6178.js`: back to its text at 6c0ffd51e0. Pull request #10223 had
  added the tunnel's forwarded headers and two control arms that assert the policy is there; with no policy those
  arms are red (measured: 4 of 58 failing), and the check as 0.8.50 shipped it is green (50 of 50).
- Kept: the Windows launcher, Kosmos.exe and their two tests, and #10048's plan files as the record.

## Proof
- On this branch, alone on this Mac: render-avatar-bundle-9672 12 of 12, render-allagents-4812 60 of 60,
  render-otheraccounts-6178 50 of 50. On main the first two are the cut's reds.

## Rejected
- Fixing forward tonight (decode the picture bundle without a data: fetch, give the all-agents check the tunnel's
  headers; branch policyfit-8909): it works, but it ships the policy to every local board for the first time, and
  what else the policy refuses is not measured for views no check opens, the Mac app's window or a real tunnel.
- Reverting the whole pull request: it conflicts in the signed Kosmos.exe.

## Weakest premise
That the Windows window's filters are sound without the board half. The owner says they are (they filter worker
requests in the window and touch neither data: reads nor other hosts); the windows check on this pull request runs
his two tests.

## What would change my mind
A red on the Windows launcher's tests, or a page check that depends on the policy being present.

## After this
kosmos#8909's board half is Homer's to land again, with policyfit-8909 as its base and the measurements this cut
did not have: a sweep of every view for refusals, an inventory of what the page connects to, the Mac app's window
and a real tunnel.
