# #6970: the Windows `kosmos` tries a refused connection once more, and says it is passing

**Posture:** production

The Windows half of #6968 (PR #6973, install/kosmos). Mirrors its behaviour and its words in
tools/windows/kosmos-cli.js.

## Done when
1. A refused connection (nothing reached the board) is asked once more after the #4580 pause (`retryPauseMs`,
   KOSMOS_RETRY_PAUSE_MS), inside the caller's own time budget. Timeouts and cut replies keep today's handling.
2. Refused again, the command says what it can see, in #6973's words: a listener still there (busy), or nothing it can
   see listening at the URL. Neither says to start or restart Kosmos, and "Is it running?" is gone for a refusal.
3. The retry is skipped wherever #6973 skips it, mapped to the Windows verbs (below).
4. cli.task-close-many-7412's refused-connection test compares the two commands' words.
5. A test with real refusals from a stub board covers each arm, and every arm fails on 8650ba3b8f.

## What was built
- `call()` is now a wrapper around `attempt()` (the old body). An attempt that ends in a refused connection
  (`connRefused`: ECONNREFUSED at the request, or at the #1765 board check, whose own connection is refused when the
  port holds nothing) is tried once more after `retryPauseMs`, if at least 1 s of the caller's bound is left (the
  Mac's rule). The second attempt runs the board check again (#6464: a proof is about the listener at that moment) with
  half of what is LEFT of the bound, so the two together stay inside it.
- `ctx.unreachable`, after a refused last call: `listeningOn(url)` reads netstat.exe. Something listening: the busy
  words. Nothing listening: the nothing-listening words. Cannot tell (no netstat, it failed, not Windows): the busy
  words, as the Mac does without lsof. Any other failure keeps its words ("Is it running?" stays for an error that is
  neither a refusal nor a timeout, as the Mac's `*)` arm keeps it).
- Words (the Mac's, less its `kosmos status` pointer, a verb the Windows command does not have):
  - busy: "Kosmos did not take the connection, so we did not X and nothing was sent. This is usually a passing
    connection problem (Kosmos busy for a moment, or restarting): try again in a moment. It does not need a restart."
  - nothing listening: "Kosmos did not take the connection and we could not see anything listening at URL, so we did
    not X and nothing was sent. If Kosmos is restarting, try again in a moment."
  - task ran, refused after an earlier 503: "Kosmos was busy and then did not take the connection, so that run was
    not recorded. Try again in a moment; it does not need a restart." (the Mac's sentence)
- `o.listening` is a seam (main's io) for a test that runs the Windows command off Windows (cli.task-close-many-7412).

## Skip sites (one plain try: `{ once: true }`, install/kosmos's _KOSMOS_CURL_ONCE)
Grepped for every second ask in the Windows command (`retryPauseMs(`, "asking once more", "asking again") and every
caller the Mac marks ONCE.
- msg's second ask after a cut reply (#4580): ONCE. A refusal there is a board that restarted and forgot the first
  copy; asking again could deliver it twice. The test reproduces the duplicate with ONCE removed.
- post's second ask after a cut reply: ONCE, the same reason.
- task ran: ONCE on every attempt. Its own #5643 loop already asks a refusal again (3 tries); with call()'s retry too
  it would be 6. told and repeat keep call()'s retry (the Mac keeps it for them too).
- Hooks that promise a short wait: `file-notices --hook` and `away --hook` pass `once: true` (added in review round 1; the Mac's _KOSMOS_CURL_ONCE sites around install/kosmos 4930 and 5002). The Mac's keep-copy and tool-failed: NONE in this command. On Windows those two
  requests are made by engine/kosmos-report-hook.js directly (its own bounded http, not call()), so they never get the
  retry; nothing to skip. Checked: the Windows CLI has no keep-copy or tool-failed verb.
- community read's 202 loop: no change. A refusal ends that loop at once; call()'s one retry inside it is the same
  as any read's.
- First asks of msg and post: keep the retry (nothing reached the board, so asking again cannot duplicate).
- task close of several (#7412): each close keeps the retry; a refusal after it is named "Not tried", as before.

## Decisions
- How the command tells "something is listening": netstat.exe, not a TCP connect probe and not the board check.
  Rejected the connect probe: the refusal this card is about comes from a board too busy to take connections (its
  accept queue is full, which on Windows answers RST, a refusal), so a connect probe at that moment is refused too and
  would read a busy board as gone, the exact wrong words. Rejected the board check: it is a connection as well, so it
  fails the same way. Rejected binding the port to see if it is taken: holding the board's port even briefly can make a
  restarting board's own listen fail. netstat lists listening sockets without connecting (the Mac's lsof does the
  same). Called by its full path under %SystemRoot%, never one on PATH; only on the failure path, so its ~0.2 s is paid
  only after a second refusal. A listening row is read by its zero foreign address (0.0.0.0:0 or [::]:0), not the word
  LISTENING, which Windows translates. No new dependency.
- The retry pause is `retryPauseMs` (the card: "the same pause"), not a new seam like the Mac's
  KOSMOS_REFUSED_RETRY_MS. The Windows command already has one pause and one seam.
- The retry lives in `call()` so every verb gets it without a per-verb change, as the Mac puts it in kosmos_curl.
- The board-check refusal is retried too. On Windows the check runs before every request, so for a port that holds
  nothing the refusal arrives there, not at the request; leaving it out would leave the restarting-board case unfixed.
- Dropped the Mac's "kosmos status" pointer from both sentences rather than inventing a Windows one: the Windows
  command has no status verb, and pointing an agent at the browser or the app is not something it can act on.

## Weakest point
netstat's reading is a moment after the second refusal: a board that finishes restarting in between reads as busy
(harmless: both sentences say try again), and one that dies in between reads as nothing listening. And netstat sees
every listener on the port, another account's included, so "something listening" can be someone else's board; the
nothing-listening sentence says "we could not see", as the Mac's does, for the opposite case.

## What would change my mind
A measured case where netstat.exe is missing or blocked on a user's computer (some managed machines restrict it):
then the busy words always show, and a tasklist- or PowerShell-based reading, or the report hook's own records, would
be worth the cost. Or a Windows board whose refusals come from something other than a full queue or a restart, where
asking again within the budget would do harm.

## Not built
- A cut reply or reset on a verb other than msg and post still says "We could not reach Kosmos to X. Is it running?"
  (the Mac says its busy words for 52/56). The card is about refusals; that sentence for a reset is a separate change.
- The "kosmos status" equivalent on Windows (see Decisions).

## Tests
- tools.windows-kosmos-cli-refused-6970.test.js (new; selected by tools/windows-tests.js by its name, and it runs on
  the Mac too, where the two netstat arms skip): 15 arms, the production path (real board token, real board check, real
  fetch) with a stub board that really stops listening. The refuse-once board listens again when the refusal has
  happened, before the command hears of it, never on a clock (#7258). Each "not asked again" arm starts with a CONTROL
  (the same verb refused once goes through), so it cannot pass on a command that never retries.
- Every arm fails on 8650ba3b8f (15 of 15). Perturbations, each red: msg's ONCE removed (3 asks, delivered twice),
  post's ONCE removed, ran's ONCE removed (2 arms), the 503-then-refused branch removed, the netstat reading ignored
  (3 arms), the 1 s minimum removed (true of the round-0 arm only: since review round 1 checks the budget before the pause, no arm pins the floor's exact value; see review round 3).
- cli.task-close-many-7412.test.js: its refused-connection test now compares the two commands' words (the Mac's
  `kosmos status` clause taken off). Its Mac arm runs on the Mac only; the Windows arm was run here.
- tools.windows-kosmos-cli-busy-4466.test.js and the other tests that read the Windows CLI: see the commit.

## Review rounds
- Round 0 (build): retry in call(), netstat listener reading, words, skip sites, new test file and the #7412 compare;
  policy tests run (see the commit).

## Handed over (12-01, Homer)
Built on 10-28 and never committed or reviewed; base 8650ba3b8f is about five weeks old. Pushed as-is so the work is not
lost. Splinter is handing #6970 to a Mac builder. Rebase onto main first; no challenge round has run. Homer does the
live proof on the Windows box when asked.

## Taken over by Renet Tilley (12-01, 09:1x CST)
- Splinter routed it with Homer's yes. Rebased onto main 16f9ce489d. Two conflicts:
  - `call()` keeps main's `c.read` read flag (kosmos#8721);
  - the #7412 test loops over CLIS, and compares the two commands' words only where the Mac command ran (it is skipped on Windows, #8378).
- Checked: main's `call()` body against the new `attempt()`. Only this card's intended changes differ.
- **Measured by Homer on the PC (one PC, one build: Windows 11 build 26100, node v24.19.0, two runs of five):** a refused loopback connection takes 0.2 to 2.1 ms (127.0.0.1) and 0.6 to 16.8 ms (localhost). So Windows does not retry the connection itself, and the retry stays as built. A down board costs about 1 s. The 1 s floor keeps a second try inside the caller's budget on a computer where refusals are slower.
- Eight existing tests asserted the old refusal behaviour, and each is updated to the new rule:
  - board-proof-1765: a down board gets the passing words, still not "could not show it is your Kosmos".
  - busy-4466 CONTROL: refused once then taken goes through in 2 calls; refused twice stops at 2, with msg adding no ask of its own.
  - community-comment-4373: the AggregateError refusal gets the new words, still not "may have been taken".
  - task-ran-retry-5643: still 3 attempts (ran's loop is ONCE), now with the passing words.
  - 570, accounts-5359, connections-4451, words-and-piped-9238: their refused-board arms read the new words.
- install/kosmos's note "the Windows verb still says 'could not reach' for 7 until #6970" now reads "says the same since #6970".
- Measured: all 154 test files that load the Windows CLI, 1700 tests, 0 fail (pause 0). The 10 changed files with the real 1 s pause: 193 tests, 0 fail.

## Review round 1
- Fixed: the budget is checked BEFORE the pause, as kosmos_curl does. Before, a refused call paused first and could overrun its bound by the whole pause, then not retry. The budget arm now uses a pause longer than the bound and asserts one try in under 5 s; it took 14.5 s before.
- Fixed: the two short-wait hooks (file-notices --hook, away --hook) pass `once: true`, as the Mac passes _KOSMOS_CURL_ONCE there. With the budget-first rule a 1 s call already cannot retry unless the refusal took 0 ms, so `once` is the guard for that edge. Arm: each hook makes one try and keeps its short wait.
- netstat's 16 MB buffer, and the overflow-reads-as-cannot-tell rule, are stated. The `o.listening` seam is described where it is read.
- Mutants on the retry rule, each red: old order (pause then check) 1; `once` ignored 5; no retry 10.

## Review round 2
- Fixed: the connect verb went round ctx.unreachable and still said "Is it running?" for a refused connection. A refusal (connRefused) now goes through ctx.unreachable as notProven did, and any other failure to connect says the Mac's plain "We could not reach Kosmos, so nothing was connected." Arms in refused-6970 and connections-4451, including an ENOTFOUND arm for the plain sentence. The mutant (refusal not routed) is red in 2 arms.
- Fixed: the 570 and accounts-5359 refused arms set the pause to 0, so they no longer really sleep 1 s.
- The hook arm states that `once` is the guard for the 0 ms edge; the budget rule decides the usual case.
- Not acted on, recorded:
  - task ran's "once Kosmos is running" fallback is reached only for non-refused connect failures, and matches the Mac.
  - The 1 s floor is tested at its extremes, not at the boundary. A boundary arm needs a pause within milliseconds of the bound, which a test cannot hold steady.
  - An AggregateError that mixes a refusal with another connect failure is retried. Nothing connected, so that is safe.
- All 154 Windows-CLI test files: 1702 tests, 0 fail.

## Review round 3
- Recorded: Windows connect now says the passing words for a refusal, while install/kosmos's connect still says its plain sentence for curl 7. The card asks for the Windows words, so the Mac is the odd one out. Filed as #9606, and a comment at the connect branch names it.
- Recorded: no arm pins the 1 s floor's exact value (0 would pass too). A deterministic arm needs a pause within half a second of the 15 s bound, so a 15 s test. Left out; the stale claim in Tests is corrected. The budget-first order is pinned (its mutant is red).
- Retitled the hook arm to what it checks (one try, a short wait). The `call()` comment and the skip-sites list name the hooks as a third `once` caller.
- The test file has 17 tests; off Windows one skips (nothing-listening) and one branches on ON_WINDOWS.

## Review round 4
- listeningOn's fixture now also has rows for a board bound to 127.0.0.1 and to [::1], an IPv6 zone id, TIME_WAIT, the port as a foreign port only, and a url with no port (port 80). The mutant "only 0.0.0.0 counts" is red.
- A nothing-listening arm runs on every OS through the `listening` seam, with a CONTROL for the busy words. The mutant that drops that branch is red.
- Comments: netstat names no process, so "something listening" may be another program; both sentences say only to try again. The refused classification is reasoned, not measured.

## Review round 5 (converged: NITs only)
- Test counts restated: the new file has 18 tests (17 pass and 1 skips off Windows). "Every arm fails on 8650ba3b8f" was measured for Homer's original 15. The 3 added since (connect, the nothing-listening seam arm, more netstat rows) are pinned by their own mutants (rounds 2 and 4).
- Recorded, not pinned: the second attempt's board check gets half of what is LEFT of the bound. Going back to the whole bound stays green, the same kind of gap as the 1 s floor.
- Recorded: the board check counts a refusal only by an AggregateError's first code (boardproof), so on a `localhost` url it is narrower than the request's rule. A comment says so; the default url is 127.0.0.1.
- Recorded: the pause's test setting is KOSMOS_RETRY_PAUSE_MS on Windows (shared with #4580) and KOSMOS_REFUSED_RETRY_MS on the Mac. A test driving both commands sets both.
- Checked against current main: merge-tree clean. The one kosmos-cli.js change since the base (f5ef5ab01b, `agent check`) gets the retry for its start POST and polling, as install/kosmos does.
