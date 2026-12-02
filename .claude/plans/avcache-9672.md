# avcache-9672: kosmos#9672, agent avatars are kept by the browser (remote boards pay a tunnel round trip per fetch)

Josh 12-01 20:16: through Kosmos+ his avatars take forever. Tunnel measured 20:18 (unauthenticated, card comment):
HTTP/1.1, about 0.29 s of tunnel time per request. Splinter 20:21: fix the no-store + per-open re-set now, measure
before and after on emulated latency.

## Change
- server.js: `GET /api/agent/<name>/avatar?v=<current version>` answering 200 sends
  `cache-control: private, max-age=31536000, immutable`. Anything else (no v, an old v) stays `no-store`, and so does
  every refusal. Taken from PigeonPete's avcache-9004 (0dc038cc3c), which closed #9004 as not needed: a rebuilt card
  does not refetch within one page. #9672 is the case #9004 did not measure: a RELOAD (every remote open of the board)
  and the agent page.
- web/index.html renderAvatar: `?v=avatarVer` instead of `?t=Date.now()`, and img.src is left alone when unchanged.
  After a save, the save handler polls (tick) before refreshAvatar, so `a.avatarVer` is the new picture's mtime and the
  address changes with the picture.
- Tests: server.avatar-cache-9004.test.js (Pete's, 4 arms); web.avatarver-2762.test.js gains renderAvatar in
  MUST_VERSION and a no-re-set arm (both red on main's page, measured).
- Comments in server.js and engine/store.js that described the old behaviour.

## Measured (EMULATED: a throwaway board, 22 agents with 58 KB pictures, Chromium, CDP latency 300 ms; not the tunnel)
| | main 804271d69b | this branch |
|---|---|---|
| cold load: avatar fetches / all rail avatars drawn | 22 / 5.3 s, 5.2 s | 22 / 5.4 s, 5.4 s |
| reload | 22 / 5.1 s, 5.4 s | 0 / 3.1 s, 2.9 s |
| agent page opened 3 times | 3 fetches | 0 |
Two runs each. The first visit is unchanged by design; every later open of the board is the case this fixes.

## Not in this branch
- Smaller pictures for the rail (a 58 KB image drawn at 40 px): a cold load still fetches about 1.3 MB.
- The authenticated tunnel run (needs a test account signed in to a test board through its own tunnel; Splinter says
  ask Baron which account his first-sign-in check uses). The "Opening..." DM and the 62.6 s attachment.
Weakest premise: that a browser keeps the immutable answer across a remote session (Kosmos+ cookies, private cache);
the emulation reloads on localhost, not through the tunnel's origin.

## Review 1 (blind, 20:31): no blockers
- W1 FIXED: a save whose own poll failed (tick swallows it; likeliest on a remote board) kept the old picture on the
  agent page, which main's ?t= hid. tick now redraws the page picture when the card's avatarKey (name, has picture,
  version) differs from what renderAvatar last drew; nothing on a poll that changes nothing.
- W2 FIXED: render-avatar-4038.js gains #9672 arms: a DIFFERENT (blue) picture reaches the page with a ?v= address,
  and a green one saved while every /api/status fails is NOT shown (control) until polls answer, then is, without
  reopening. Run headless: all pass; with the tick hook removed the last arm FAILS (measured).
- NIT taken: the text-matching no-re-set arm is replaced by a behavioural one (the page's own avatarKey + renderAvatar
  in a vm against an element counting src writes). Controls: main's page 3 red, no comparison 1 red, no hook 1 red.
- NITs not taken, with reasons: ?v=0 while hasAvatar (the file cannot be stat'd) is never cached and rare; second-
  granularity file times (HFS+, exFAT) could share a version between two saves in one second: Kosmos data lives on
  the system volume (APFS/NTFS/ext4).

## Review 2 (blind, whole branch, 20:38): no blockers, no warnings
- Minor FIXED: tick's hook could redraw a swarm's cluster at 88 px while laid out at width 0; it now stands aside
  while the swarm cluster shows (renderAvatarSwarmOnly already repaints it every poll with #718's rule).
- Nit FIXED: the blue arm waits for the src to change (Saved. is written before the save's poll), not 500 ms.
- Nit FIXED: render-avatar-4038.js now proves the cache: fetch(src, {cache: 'only-if-cached'}) answers 200, and a
  wrong version is not cached. With main's server.js (no-store) that arm FAILS (measured).
- Not taken: initials tint after a rename without a picture change (main never repainted it either); private
  immutable pictures stay in a shared browser's disk cache after sign-out (pictures only).

## Review 3 (blind, whole branch, 20:43): one warning, one nit
- WARNING FIXED: polls overlap, so a poll sent before a save or remove that answers after the save's own poll would
  redraw the OLD picture, from the browser's cache since its address was kept. The hook now runs only for the newest
  answered poll (`!(tick.answeredSeq > pollSeq)`), as the instruction box guards with pollEpoch. Test arm added (red
  with the guard removed, measured); the browser check still passes, so the hook runs (a ReferenceError in tick would
  be swallowed and fail its last arm).
- NIT not taken: reopening an agent whose picture FAILED to load no longer retries at once; avatarRetrySoon's backoff
  (5 s doubling to 60 s) already retries the same address. Main's ?t= per open was an accidental manual retry.

## Review 4 (blind, whole branch, 20:48): no blockers, no warnings, three nits
- FIXED: the swarm stand-aside had no test; the web test now pins it (red with the guard removed, measured).
- FIXED: on a disk recording only seconds (HFS+, FAT, some shares) two saves in one second share a version, and with
  immutable the first would be kept a year. A whole-second mtime now stays no-store (1 save in 1000 on APFS loses its
  cache, costing a fetch). Server test arm sets a whole-second time with utimes and expects no-store (red without the
  rule, measured); the kept-answer fixtures save until the time has milliseconds, so they cannot flake 1 in 1000.
- Not taken: the hook also runs with the agent page closed (CURRENT stays set): one fetch per actual picture change.

## Review 5 (blind, whole branch, 20:52): no blockers, one warning
- WARNING FIXED (caused by review 4's rule): render-avatar-4038.js required the page picture to be cached, but a save
  landing on a whole second is no-store by design, so the check went red 1 run in 1000 on correct code. It now expects
  NOT kept in exactly that case (and says so in the line).
- Nit FIXED: the cache control now fetches the same picture at its unversioned (no-store) address and shows it is not
  kept, instead of probing an address never requested.
- Nit FIXED: stale header line and a misplaced comment in web.avatarver-2762.test.js.
- Not taken: a remove whose own poll fails keeps the removed picture (from cache) beside "Picture removed." until the
  next poll that answers (seconds; main showed a broken image instead). LAST is written by late polls too (predates
  this branch; one poll cycle).

## Review 6 (blind, whole branch, 20:59): no blockers, no warnings, three nits. CONVERGED.
- FIXED: five comments in web/index.html and one in render-avatar-steady-8990.js still said avatars are always
  no-store; now past tense or "a changed address is always fetched".
- FIXED: a no-op wait in render-avatar-4038.js (waited for a ?v= already set) removed.
- Not taken: the tick-hook unit arms are text matches; the behaviour is proven by render-avatar-4038.js's last arm
  (red with the hook removed, measured) and its cache arm (red with main's server.js, measured).
After review 6: render-avatar-4038.js all pass, render-avatar-steady-8990.js 16/16, unit files 24/24.
