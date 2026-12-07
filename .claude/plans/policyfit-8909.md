# policyfit-8909 (kosmos#8909 follow-up; the 0.8.51 cut's two red page checks)

## Measured first
- The 0.8.51 cut (2026-12-07 00:12) stopped at step 3b: render-allagents-4812 and render-avatar-bundle-9672 red,
  twice each, the same assertions.
- Each check, run alone on this Mac: green on 6c0ffd51e0 (the tree 0.8.50 shipped from, just before pull request
  #10048), red on #10048's merged head 09a72eaa92 (avatar 4 of 12 failing, all-agents 30 of 60 failing).
- #10048 puts `content-security-policy: connect-src 'self'` on every response the board makes on this computer and
  lifts it from the page only when the request came through the tunnel (the three forwarded headers).

## In this branch
- `web/index.html`: the rail's picture bundle is decoded in the page (atob into bytes, then a Blob), no longer by a
  fetch of a `data:` address. On a board opened on the computer itself the policy refused that fetch, so every
  picture fell back to its own request: the pictures still showed, the one-request bundle (#9672) did nothing there.
  The policy is not changed.
- `docs/browser-checks/render-allagents-4812.js`: its stand-in for the Kosmos+ address now sends the three headers
  the real connector sets, the same lines render-otheraccounts-6178 got in #10223. Without them the board answered
  as a local one, kept the policy on the page, and no other computer could be read. Check only.

## Proof
- Both checks green on this branch; both red on main at 5ad15e3e82 (the branch without the two edits).
- render-otheraccounts-6178 green; the unit tests that pin the bundle and the policy green (55 of 55 across six files).
- The check's own CONTROL A (a 127.0.0.1 window shows no other-computers section and asks no other computer) passes
  on 6c0ffd51e0 and here: a local board never read other computers, before the policy or after.

## Rejected
- Reverting #10048: it conflicts in tools/windows/Kosmos.exe, a signed binary, and removes a reviewed security change
  to repair one harness and one fallback.
- Adding `data:` to the policy: whether the policy may be widened is its owner's decision; the page does not need it.
- Changing only the avatar check to send forwarded headers: it would hide that a local board lost the bundle.

## Weakest premise
The earlier comment chose the data: fetch to keep a byte loop off the main thread during start-up. The loop now runs
there. For Josh's 22 pictures it is small next to the start-up reads, but it is not measured on a slow computer.

## What would change my mind
A measured start-up cost from the loop on a real board, or the policy's owner deciding the policy should allow data:.
