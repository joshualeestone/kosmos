---
pre_challenge: true
method: challenge-loop
branch: avsmall-9672
diff_hash: 5252f05177198e4fc8908cec8681c8e83a8800ab50a413349d8a9c15c20943a9
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T01:17:31Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9672 slice 2. Three blind rounds, each over the whole branch against origin/main. Round 3 found nothing above MINOR: converged.

The branch: GET /api/avatars (engine/avatarbundle.js) answers every agent picture in one revalidated response; the page asks for it before its start-up reads and draws each picture from a blob: address only at the version status reports (avatarSrc), else from the per-agent route as before.

Validation: pre-PR selection on 9656f48eda, 4602 tests, 4601 pass, 0 fail, 1 skipped, EXIT=0, both browser-check gates passed. Browser checks run by hand on the branch: render-avatar-bundle-9672 (4 of 4 at 300 ms latency), render-avatar-steady-8990 16/16, render-chart-picture-9498 45/45, and 14 more avatar-related checks green.

#### Iteration 1: 1 BLOCKER, 1 MAJOR, several MINOR
- [BLOCKER] fixed: three existing tests pinned the literal route form (task-card-761, avatarver-room-2770, org-view); now accept avatarSrc(name, ver).
- [MAJOR] fixed: browser checks that prove the route path (8990, 9498) now answer the bundle 404.
- [MINOR] fixed: the bundle leaves out any key nameRefusal refuses and removed agents; one directory read; HEAD reads no picture; data: decode off the main thread; page swap tested.

#### Iteration 2: 1 MAJOR, 2 MINOR
- [MAJOR] fixed: one roster read per answer (nameRefusalIn), not one per picture.
- [MINOR] fixed: cross-site and sibling reads refused, as the board's other whole-board reads.
- [MINOR] fixed: removal and an unreadable removed list tested through the route.

#### Iteration 3: no BLOCKER, no MAJOR
- [MINOR] fixed: an answer with a picture that failed to read is sent no-store.
- [MINOR] kept, measured: the roster read stays synchronous. Async let the first status poll overtake the bundle (1 of 2 runs), spending the round trips this saves; one read is what each single picture request already costs.
- [NIT] fixed: format tag in the etag; null-prototype pictures map; refusal wording.
- [NIT] kept: blob URLs are not revoked (one bundle per load, capped at 4 MB).
