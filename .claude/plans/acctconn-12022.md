# acctconn-12022: Connections lists the connectors in the person's Claude account

Card: kosmos#12022 (design comment issuecomment-8238676151). Owner: Renet Tilley.

## Why
A connector added on claude.ai or in the Claude app works in an agent's session, but the Connections tab never showed
it: no file Kosmos reads holds it (engine/roomconnections.js). `claude mcp list` is the one reader.

## What
- engine/acctconn.js: parse `claude mcp list` (`claude.ai <name>: <url> - <state>`), names and states only (a URL can
  carry a key); an unknown output shape is could-not-read, never none. One run per Claude account (accounts.list(),
  api-key accounts skipped), the default with CLAUDE_CONFIG_DIR removed (accounts.js decoy-config note; win32env helpers),
  others with their folder; cwd is a fresh folder under the system temp folder, removed after, and the run is refused
  when the account config marks it or any folder above it trusted (trust is inherited: measured). The real run only
  happens where claudesignout's mayRunForReal would allow it (not a test board, dry run or test runner).
  A run that ended in an error, or any `claude.ai` line we cannot read, is could-not-read.
  Saved to store.ROOT/acctconn.json with the time; one refresh at a time.
- server.js: GET /api/connections/account reads the saved list only; POST .../refresh runs it. Both behind
  crossSiteRead. A 5-minute tick refreshes when due() says so (6 h, or once after 30 min when an account could not be read), behind liveExecutionAllowed.
- web/index.html: "From your Claude account" box under "What your agents found": rows name + state, "Checked <ago>",
  one Refresh button. No actions, no explainer (absolute simplification).

## Measured
- Claude Code 2.1.358: a fresh empty folder UNDER the home folder (home trusted) started the Discord plugin (✔ Connected).
- Claude Code 2.1.358: in a project folder, mcp list printed `claude.ai Ramp ... Disabled for this project` and started
  the Discord plugin server; in an empty untrusted folder, Ramp read Connected and the plugin read "Not checked".

## Tests
- engine/acctconn-12022.test.js (parser on captured output, states, save/read, joins, real run env + cwd via a fake).
- server.acctconn-12022.test.js (GET runs nothing with a POST control, cross-site refused, page wiring).
- Mutations: env removal and cwd removed -> red; GET running refresh -> red.

## Review log
- R1 (opus, at bd2fbe09b6): 1 BLOCKER, 5 WARNING, 2 CONVENTION, 2 NIT.
  - BLOCKER run folder under home is trusted by inheritance: MEASURED true (Discord plugin started from ~/.cache/<new>).
    FIXED: fresh mkdtemp under os.tmpdir(), removed after; trustedAbove() refuses a trusted ancestor (unreadable config
    counts as trusted, a missing one not). Test with a control that the fake does start when nothing is trusted.
  - W parse skipped unreadable claude.ai lines (box could say None): FIXED, any such line -> ok:false; a no-URL line reads.
  - W run error ignored (timeout keeps partial stdout): FIXED, err -> ok:false.
  - W POST not gated on a test board: FIXED in runList via mayRunForReal (same as claudesignout); server test uses a
    setRunner seam and asserts a test board without it saves could-not-read.
  - W Windows env spelling: FIXED with win32env envDelete/envSet.
  - W HOME vs AGENT_WORKFORCE_HOME: closed by mayRunForReal, which requires both to be the real home.
  - C failed Refresh silent: FIXED, "Could not check" (browser check asserts it). C box before the first run shows a
    heading and Refresh only: kept on purpose, Refresh is the action and the value appears once pressed.
  - C cross-site test cannot tell which guard: the GET is guarded only by its own check; mutation (GET check removed) is
    red. The POST is also behind the global write guard, which is fine.
  - NIT temp file mode: FIXED (rm then flag wx). NIT 20 accounts x 60 s worst case: not taken (accounts are few).
  - Mutations: err ignored, trust check off, bad line skipped, gate off, GET cross-site off: each red; restored green.
- R2 (sonnet, at 52183ebb5b): 0 BLOCKER, 3 WARNING, 2 CONVENTION, 2 NIT.
  - W Windows temp folder is under the home folder, so a trusted home refuses every run: FIXED, runBases() tries
    ProgramData\Kosmos and Public\Kosmos first on Windows, then the temp folder; the first base no trusted folder
    covers is used; all covered -> refused, nothing started (tested with a trusted and an untrusted base).
  - W an empty list after a failed fetch reads as None; inherited sign-in variables: FIXED, AUTH_ENV stripped from the
    run (tested: none reaches it); an empty list is None only when claudeAiMcpEverConnected is empty, else
    could-not-read (weakest premise: a person who removed every connector sees "Could not read", the safe direction).
  - W no test fails with the gate replaced by true: FIXED, the server test's fake claude leaves a mark and the test
    asserts none; an engine test without mayRun asserts no mark, with a control that the same fake starts when allowed.
  - C "the CLI reads" (no CLI does): FIXED. C timer comment credited the wrong gate: FIXED, it names mayRunForReal.
  - NIT user-scope stdio servers from an untrusted folder: MEASURED with a throwaway config and a marker server: not
    started untrusted, started when trusted (control). NIT STATES vs CA_WORDS: test now checks they agree.
  - Mutations: gate always true, auth env kept, ever rule off, first base regardless: each red; restored 20/20.
- R3 (opus, at 251f2777b9): 0 BLOCKER, 3 WARNING, 1 CONVENTION, 6 NIT.
  - W a hung child (SIGTERM only, output held open) blocks every Refresh: FIXED, a hard timer SIGKILLs and answers
    could-not-read; `done` answers once. Test: a child that sleeps 30 s answers in under 5 s, folder removed.
  - W unreadable config or absent field still allowed None: FIXED in part. Unreadable or a non-list field -> unknown ->
    could-not-read (test: the fake corrupts the config during the run, so the trust check passed first; a
    first version of this test passed for the wrong reason, because the trust check refused the corrupt config
    before running, caught by mutation). An ABSENT field stays "no": MEASURED, a fresh config has no such field, so
    treating absent as unknown would show "Could not read" forever to everyone with no connectors. Weakest premise:
    a future Claude Code that drops the field AND a failed fetch would read as None.
  - W Windows ProgramData/Public are writable by other accounts and untested: FIXED by dropping them; only the temp
    folder; on Windows with a trusted home the box reads "Could not read" (header says so).
  - C comments: TMPDIR sentence and AUTH_ENV "each account answers for itself" softened; AUTH_ENV adds
    ANTHROPIC_BASE_URL and CLAUDE_CODE_USE_FOUNDRY.
  - NIT failed Refresh hid the age: FIXED ("Could not check. Checked 2 hours ago"). NIT read() shape: FIXED (filters
    accounts and rows; state must be a STATES key; page uses hasOwnProperty). NIT a trust entry per run: MEASURED,
    three runs left no entry in the home config. NIT name with ": ": FIXED (greedy name before the URL); cap now 200
    and over the cap is could-not-read. NIT inflight join with other deps, no cooldown on POST: not taken (one
    caller in production; the POST is behind the cross-site guards and is the person's own press). NIT source-text
    page test: kept, the browser check covers behaviour.
  - Mutations: no hard timer, unreadable config -> no, silent cap, read unfiltered: each red; restored.
- R4 (sonnet, at 7fd6b389dd): 1 BLOCKER, 1 WARNING, 3 NIT.
  - BLOCKER (introduced by my R3 greedy name): a state holding ": " moved the split and carried the URL (key and all)
    into the saved, served and painted name; MEASURED by the reviewer with parse(). FIXED: the regex is anchored on the
    URL's scheme with a lazy name, and a name holding "://" is refused (could-not-read). Tests: the three reviewer lines
    plus a no-URL one; none leaks SECRET. Mutations: the old regex red; allowing "://" red.
  - W the strip test read its expectations from AUTH_ENV: FIXED, names written out in the test; dropping
    ANTHROPIC_API_KEY from AUTH_ENV is red.
  - NIT hard-timer comment overclaimed (execFile destroys the streams at timeout): FIXED, it says only a `claude` that
    ignores SIGTERM. NIT no test for the 6-hour tick: not taken; the tick is two lines calling due() and refresh(),
    both tested, and a board-level timer test would need a fake clock across server start. NIT saved rows not matched to
    the current accounts after an account switch: not taken; "Checked <when>" shows the age and Refresh corrects it.
- R5 (opus, at a0dea39b30): 0 BLOCKER, 2 WARNING, 4 NIT.
  - W "the URL never reaches a name" was broader than the code (a scheme-less or protocol-relative URL followed by
    ": - " landed in the name; measured by the reviewer): FIXED, a name holding "//", "?" or "=", or a state holding
    "://", is refused (could-not-read); the comment now says it catches the URL shapes we know. Mutation red.
  - W the real run path was never run against the real claude: MEASURED. One real refresh() through runList on this
    computer (default account, a temp data folder): 2.4 s, both real connectors read (Claude Docs on, Ramp on), no
    temp folder left; the open stdin did not hang it. And `claude mcp list` exits 0 when a server fails its check
    (throwaway config, failing marker server), so one dead connector does not sink the account.
  - NIT name with ": - " cut short: FIXED by the state "://" refusal. NIT case-folded de-duplication: FIXED, exact names.
    NIT stateOf "authenticat" anywhere: FIXED, only a state starting "Needs". NIT a failed read resets the clock for 6 h:
    FIXED in part, an account that could not be read is retried after 30 minutes (RETRY_MS); the failed answer is still
    saved as could-not-read with its time (the honest direction). Mutation (no retry) red.
- R6 (sonnet, at 18e4bcfe0c): 0 BLOCKER, 1 WARNING, 1 CONVENTION, 4 NIT.
  - W (introduced by my R5 retry): a permanently failing account would health-check every account every 30 minutes
    forever: FIXED, the file keeps failStreak; due() retries after RETRY_MS only after the first failing read in a row,
    then REFRESH_MS; a clean read resets it. read() and refresh() keep the page's shape. Mutation (retry forever) red.
  - C timer and header comments omitted the retry: FIXED.
  - NIT the "?" "=" "//" refusals could not fail alone: FIXED, one name per character; each mutation red.
  - NIT a person-named connector with "?" or "=" blanks the account: not taken; refusing is the safe direction for a
    rule whose purpose is that no URL reaches the page, and real directory names hold none of them.
  - NIT "Connected · tools fetch failed" read On: FIXED, any "fail" word reads failed (the exact text is the
    reviewer's assumption; the rule fails safe either way). Mutation red.
  - NIT header "never reaches the disk" overclaimed: FIXED, it now points at lineOf's shapes.
- R7 (opus, at 0a9e92b35d): 0 BLOCKER, 1 WARNING, 1 CONVENTION, 3 NIT.
  - W a file without failStreak defaulted to 1 even when all accounts were ok, so the first failure became streak 2
    and skipped the retry (MEASURED by the reviewer): FIXED, the default is 1 only when the file shows a failed
    account, else 0. Test both arms; mutation (default 1) red.
  - C view()'s comment had been left above read(): FIXED.
  - NIT a save that keeps failing would make due() true on every half-hour tick: FIXED, an in-memory lastAttempt holds
    the timer for RETRY_MS after any read (test: the saved file is a folder, so the save fails; mutation red).
  - NIT a Refresh press counts toward the streak: kept deliberately, written into due()'s comment (it only moves the next
    automatic read later; the person can press again).
  - NIT redundant `^failed\b` beside `\bfail`: removed.
- R8 (sonnet, at f6062a10cf): 0 BLOCKER, 2 WARNING, 1 CONVENTION, 1 NIT.
  - W a tick period equal to RETRY_MS landed every read one tick late (retry at 60 min, refresh every 6.5 h; measured
    by the reviewer): FIXED, the tick is every 5 minutes (due() is a file read), so a read lands within 5 minutes.
  - W (introduced by my R7 hold) the retry-age assertion was answered by lastAttempt, so `retry ? 0` survived
    (measured): FIXED with a forgetAttempt() seam before the age assertions; that mutation is now red.
  - C three tests passed only after an earlier test created the data folder: FIXED, the folder is made at load; each
    of the four file-writing tests passes alone.
  - NIT an unreadable account list saved an empty list over the good one: FIXED, refresh() keeps the saved list;
    mutation red.
- R9 (opus, at 41ff7f355c): 0 BLOCKER, 1 WARNING, 2 CONVENTION, 3 NIT.
  - W (introduced by my R8 early return, and an older R7 save-fail path) a Refresh that checked nothing answered the old
    list as fresh, so the page never said "Could not check" (measured by the reviewer): FIXED, both paths answer the
    saved list with checked:false and the page paints it but says "Could not check. Checked <when>". Engine tests for
    both paths, a browser check arm; mutations (marker removed, page ignoring it) red.
  - C the hold comment still said half-hour tick: FIXED. C the plan's What still said a 30-minute tick: FIXED.
  - NIT the early return did not set lastAttempt: FIXED (test: due() held after it). NIT a clock set back stalled the
    timer: FIXED, a saved time or attempt in the future counts as due (test with a control; mutation red). NIT the
    missing-field retry arm could not fail alone: FIXED with a RETRY_MS - 1 arm after forgetAttempt().
- R10 (sonnet, at 2659d0f148): 0 BLOCKER, 2 WARNING, 1 CONVENTION.
  - W a read with no account to ask was saved as a checked empty list, later shown as "Checked <when>" with no rows
    (measured by the reviewer): FIXED, no account means nothing saved or stamped and an unchecked answer; the page shows
    no time for a saved read with no account. Engine test both ways, browser arm; mutations red.
  - W CORRECTION TO MY R9 LOG: I wrote that the clock guard's mutation was red for "a saved time or attempt"; it was red
    only for the saved time. The future-attempt half had no test (the reviewer measured the mutant green). FIXED: a test
    with a future attempt and a control; the mutant is now red.
  - C the POST's rejection branch answered without checked:false: FIXED.
- R11 (opus, at d0289f6b12): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 3 NIT.
  - W the no-account early return's hold had no test (the reviewer measured 12 list reads an hour without it, 2 with):
    FIXED, the no-account test asserts due() held after it, with a control; mutation red.
  - NIT a Refresh after the last account went kept the box shown: FIXED, the POST answers hasAccount as the GET does
    and caPaint shows or hides by it (browser arm; mutation red).
  - NIT a late tab-open GET could replace a newer Refresh paint: FIXED, caPaint ignores an answer older than the list on
    screen unless it is an unchecked one (browser arm; mutation red).
  - NIT two unwrapped header lines: FIXED.
- R12 (sonnet, at 1be0498a9a): 0 BLOCKER, 1 WARNING (reasoned), 0 CONVENTION.
  - W (introduced by my R11 skip) after the clock was set back, a real Refresh answer stamped before the list on screen
    was not painted, nor its hide applied: FIXED, the older-answer skip applies only to the tab-open GET (caPaint's
    fromOpen); a Refresh answer is always painted. Browser arm with a future-stamped list on screen; mutation red.
- R13 (opus, at 778b8d5a8e): 0 BLOCKER, 1 WARNING (reasoned), 1 CONVENTION, 2 NIT.
  - W the tab-open skip still compared saved times, so after a clock set back a newer list on reopening was dropped:
    FIXED by a different mechanism, not a patch: a count of Refresh presses (CA_SEQ). A tab-open answer is dropped only
    when a Refresh started after it was asked for; saved times are no longer compared. Browser arms: a GET held until a
    Refresh has painted is dropped, and a later opening stamped earlier is painted; mutation (no count check) red.
  - NIT an unchecked Refresh then a GET with an equal time erased "Could not check": closed by the same count.
  - C stateOf's comment said "the last ' - '"; it is everything after the first ' - ' past the URL: FIXED.
  - NIT an unreadable account list made hasAccount false and the box vanish on Refresh: FIXED, view() answers null
    when it cannot tell, and the page leaves the box as it is (test; mutation red).
- R14 (sonnet, at 01449d0bc4): 1 BLOCKER, 1 WARNING, 0 CONVENTION, 2 NIT.
  - B the three real-run tests passed their Windows skip AFTER the function, where node:test ignores it, so the nightly
    windows-rest job would run shell-script stand-ins and fail (the reviewer measured the ignored skip): FIXED, the
    options now come before the function; forcing the skip true skips all three (measured).
  - W no test could fail if an arm of my copied run gate was removed (NODE_TEST_CONTEXT answers first): FIXED by
    removing the copy. acctconn uses claudesignout's mayRunForReal, whose test checks every arm in a child process with
    a positive control (removing the test-board arm there: red), and a new test asserts it is that same function (a
    re-copy: red).
  - NIT a URL inside a state line blanks the account: KEPT, it fails toward "Could not read", never a wrong state, and
    2.1.358 was not seen printing one. NIT a long header line in the browser check: FIXED.
- R15 (opus, at dcef1dc65a): 0 BLOCKER, 0 WARNING, 1 CONVENTION, 3 NIT.
  - C the header listed the gate's refusals incompletely (no test runner, no own Claude config): FIXED, it now points
    at mayRunForReal's own list.
  - NIT CORRECTION TO MY R14 LOG: "a re-copy: red" holds only for a re-copy exported as mayRunForReal; a local copy
    under another name with the import still exported stays green. Kept as is: the round-2 part-4 arm catches a gate
    that is gone, and a renamed partial copy is a deliberate act a reviewer sees in the diff.
  - NIT a failed save left acctconn.json.<pid>.tmp behind after a restart: FIXED, removed in the catch (test; mutation red).
  - NIT two unlabeled accounts both headed "Account": FIXED, "Account 2", "Account 3" (browser arm; mutation red).
- R16 (sonnet, at 79991b0228): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 1 NIT. CONVERGED.
  - NIT the "Account 2" numbering covers a shape accounts.js barely produces (every non-default account has a folder
    label): KEPT as harmless defensive code, as the reviewer says.
- Validation 1 (after R16, rebased on main): 5 repo guards red, all mine, none seen by my own tests:
  - engine.reachable: forgetAttempt is a test-only export: excused by file in SEAMS_5548 with its reason.
  - rawwrites-8718: a new raw writeFileSync: the save now goes through store.saveFlushed (the board's atomic write,
    which cleans its own temps). A newly created file is now at the umask default like the board's other data (saveFlushed keeps an existing file's mode); it holds
    connector names and states only, nothing secret.
  - browser-checks-wired: render-conn-acct-12022 added to gated.txt (sorted).
  - web.conn-shelf: its arrival regex now includes paintConnAcct().
  - web.memory-words: the page may render "Unknown" only through memUnknown(); the connector word became "Unclear", then "Could not tell" (R17).
- R17 (opus, at d472e36eac): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. Clean.
  - NIT "Unclear" judges the connector; the page already says "Could not tell" for this meaning: TAKEN.
  - NIT my Validation 1 line overstated the mode change: CORRECTED above.
- R18 (sonnet, at 1f7276af35): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 1 NIT. CONVERGED.
  - NIT no browser fixture row renders "Could not tell": KEPT. At 390 px the row is one column and the word is as long as
    "Needs sign-in", which is fit-checked; the server test pins CA_WORDS to STATES.
