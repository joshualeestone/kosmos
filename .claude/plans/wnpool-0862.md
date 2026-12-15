# wnpool-0862: the 0.8.62 What's New (kosmos#11126)

Asked by Splinter 12-14 18:11, done the way wnpool-0861 (#11087) did 0.8.61. Branch from origin/main 5698fb421d.

## What finished looks like
- `web/whats-new.json` is the 0.8.62 window, built by `node tools/whats-new-pool.js build 0.8.62`, and
  `node tools/whats-new-check.js 0.8.62` passes, with the What's New tool and page tests.
- The iPhone band (#11107, PR #11110) shows at the bottom of the box on Mac and Windows. It is code in #11110, not a
  pool item, and merges on its own after the 0.8.61 cut; this branch does not carry it.
- "Pin a reply as the current decision" (#11115, Baron) is a highlight if it merges before the 0.8.62 freeze. No
  line is written until its PR exists: the line has to say what was built.
- The marketplace (#11111, PR #11117) is a highlight in ITS OWN COMMIT, kept last, so it can be dropped (git rebase
  --onto its parent, then rebuild) if Josh does not say "on for everyone".
- A What's New screen in docs/browser-checks/mobile-shots.js that opens the window from the branch's own built file,
  in the Mac view and the Windows view, so every release's window can be shot the same way.
- Shots of the window, light and dark, Mac and Windows, with the band, in ~/work/design-shots/kosmos-11126.
- A DRAFT PR, rebased on main and re-read until the cut; it merges last. No merge under a hold.

## Cumulative window (how the build picks)
The window is the top 5 PENDING pool items since the last release that reached prod (lastProd 0.8.60 today). 0.8.61
is on staging, not prod, so its five are still pending: a build now shows them with any 0.8.62 item that outranks
them (each release ranks from 1; ties go to the newest). If 0.8.61 is promoted before the 0.8.62 cut, the build at
the cut records that and marks its five shown. So the window is rebuilt at the cut, and the shots taken now show the
0.8.62 items as they will look whichever way that goes.

## Source
Merged to main after the 0.8.61 freeze f88e7e2a5d, up to 5698fb421d: only the 0.8.61 What's New and the version bump
(both release work). Nothing user-facing yet; main is under the 0.8.61 merge hold. Re-read at each rebase.
