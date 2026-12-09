---
pre_challenge: true
method: challenge-loop
branch: notifysec-10618
diff_hash: 483611771696aa621b54ac7f79460753f334633ed1bb4fcf1f587fd6d7048bb3
validation: render-notifysec-10618 14/14 through tools/browser-checks.sh at ee53598523 (on main the section does not exist, so every arm fails); render-waiting-badge-4025, render-sound-master-2436, render-push-718 all pass with the move; the six surface-gate checks pass at 7af0a0009d; web.settings-nav 8/8; the 541 web.* and browser-checks root tests; browser-checks-* and tools.browser-checks-* guards; design shots, 12 at desktop and iPhone 15, light and dark, 0 flagged
subdir_audit: passed
timestamp: 2026-12-09T22:45:20Z
iterations: 2
converged: true
---

#### Iteration 1 (Opus, blind, whole branch)
- [IMPORTANT, fixed] Row words misdescribed #7210's levels ("Only posts that name you" omitted needs-you and ready).
  Rows now use the project's own words: All, Mentions only, Muted; the box's line spells out Mentions only.
- [IMPORTANT, fixed] A read taken over by a newer one could show "You are not on a project yet." on a first visit.
  The kick reads again once, the page's pattern, then believes PJ_READ_FAILED.
- [NIT, fixed] Archived projects left out; rows follow PJ_SORT; the Sounds comment records the second move.
- [NIT, accepted] Back from a project's settings goes to the project, where the change was made.
- Checked fine: the move is byte-identical; no painter is tied to Computer; no TDZ at boot; no Swift or server link.

#### Iteration 2 (Sonnet, blind, whole branch)
- No blocker. The retry fires only when a newer read took over (true is returned on a recorded failure too).
- [NIT, accepted] Three reads racing on one arrival can leave the previous read's flag; the next arrival repaints.
- [NIT, accepted] "could not be read" stays until the section is reopened, and says so.
- [NIT, accepted] No arm stages a read taken over: it would mean stubbing loadProjects, the code under test.
- Checked fine: sortProjects is pure; copy matches levelAllows; arms can fail; Change works by keyboard.
