---
pre_challenge: true
method: challenge-loop
branch: youpic-10842
diff_hash: 0dcf63a53b3c87d6fe7df2f9ce15924611dc9bb4908cb49c38560bf2105b10d4
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T00:42:54Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, blind (Opus, Sonnet, Opus). **Converged:** round 3 found no blocker and no should-fix.

### Iteration 1 (Opus): 0 blockers, 2 should-fix, 3 nits
- [WARNING] a time-and-size version: two same-size crops saved in one second on a whole-second disk share it and the first is kept for a year. Fixed: the version is a hash of the bytes.
- [WARNING] HEAD answered from a stat while GET read the file: a folder or unreadable picture made HEAD say 200 and GET 204 (a broken image asked for every minute). Fixed: HEAD reads as GET does.
- [NIT] rows already drawn keep the old address until their next rebuild (as before). [NIT] test gaps: empty file, same size. Taken. [NIT] an old comment in render-thread.js, not this change.

### Iteration 2 (Sonnet): 0 blockers, 1 should-fix, 4 nits
- [WARNING] the same-second test stamped only the second save, so a millisecond time-and-size version passed it. Fixed: both saves stamped, with a control that they share time and size; the old version now fails it.
- [NIT] hashing on every HEAD: a few ms for 937 KB, left. [NIT] savePicture is not atomic: a 60 s window at worst, outside this change. [NIT] a stale comment: fixed.

### Iteration 3 (Opus): no issues found (0 blockers, 0 should-fix), 4 nits
- [NIT] taken: a save or remove now shows at once even if the HEAD after it fails; the page test asserts the fetch exists.
- [NIT] left: ctime or inode versions are not what anyone proposes; btrfs folder sizes.

### Validation
- server.youpic-10842.test.js 4/4. With main's server.js: red; with main's page: red; with a time-and-size version: red.
- Related web/server tests plus every engine.* and ci.* lint and server.test.js: 1229 pass, 0 fail (3 skipped).
- Not yet measured in a browser with a slow route (the card's own check); the cache answers and the page's address are proven by the tests.

### Second part (12-11, after the slow-route look): the blink was WebKit's service worker, not the cache answer
Measured on a throwaway board with the picture route slowed to 2 s: WebKit blanked the person's picture on 14 of 14 DM redraws (main and the first version of this branch alike), 0 with the worker off. The page now keeps one blob: copy per version; WebKit DM 0 of 14, real room 0 after the first post, Chromium 0.

### Iteration 4 (Opus): 0 blockers, 2 should-fix, 3 nits
- [WARNING] the repaint waited for the whole download: now paints at once, then again from the copy; 15 s limit. Fixed.
- [WARNING] old copies let go after 10 s while unredrawn rows pointed at them: never let go. Fixed.
- [NIT] taken: removal drops the copy; overlapping asks; a failed-change test.

### Iteration 5 (Sonnet): 0 blockers, 2 should-fix, 2 nits
- [WARNING] AbortSignal.timeout is missing before Safari 16: AbortController with a timer. Fixed, tested without it.
- [WARNING] the test stub hid that. Fixed. [NIT] taken: a late answer from before a remove is dropped (newest check wins); no download while the board does not answer.

### Iteration 6 (Opus): 0 blockers, 1 should-fix, 1 nit
- [WARNING] a remove's check dropped by a newer unchanged tick never painted: the paint is handed on. Fixed, tested.

### Iteration 7 (Sonnet): 0 blockers, 1 should-fix, 2 nits
- [WARNING] with no version from the board, a save kept the same address: ?v=0.<saves>. Fixed, tested. [NIT] the save paints at once. Taken.

### Iteration 8 (Opus): 0 blockers, 1 should-fix, 1 nit
- [WARNING] remove did not show at once. Fixed. [NIT] a failed version retried every minute. Taken.

### Iteration 9 (Sonnet): 0 blockers, 1 should-fix, 2 nits
- [WARNING] one transient failure left a version unkept all session: it waits 10 minutes, and a kept copy clears it. Fixed, tested. [NIT] the overlap test passed for the wrong reason: it races two real downloads now. Taken.

### Iteration 10 (Opus): No issues found (0 blockers, 0 should-fix), 1 nit
- [NIT] taken: an answer at another version waits 10 minutes too.
Converged. Every fix above has a test that was seen red without it. Picture-related tests: 461 run, 460 pass, 0 fail.

### Browser check (12-11, after CI's #1720 gate red): render-youpic-10842.js
- Rebased on main. Added the browser check the plan promised: Chromium and WebKit, one held copy per version, three redraws draw only it, the minute check asks and downloads nothing, a picture changed elsewhere is held anew from one download, CONTROL with the download refused. 30 of 30; perturbing youPicUrl to skip the copy turns 4 red.
- Review 1 (Sonnet): 0 blockers. [WARNING] an image-count bound could flake as several places paint from the route first: FIXED, only copy downloads are counted. [WARNING] the no-download count adds little beside the src read: label says so. [WARNING] service workers blocked: scope stated. [NIT] the minute check must be seen to ask: FIXED (HEAD counted). [NIT] fixed 3 s wait in the control: FIXED (waits for the recorded refusal).
- Surface gate: render-chart-picture-9498.js (45/45) and render-avatar-bundle-9672.js (12/12) run green here; per-check trailers. Both gates rc 0; tools.shell-shard-4317 and the branch's tests 64/64.
