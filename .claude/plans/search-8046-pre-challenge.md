---
pre_challenge: true
method: challenge-loop
branch: search-8046
diff_hash: 91419c8f35d141843d5cac76cb6ceb715e23b677d8ba9a8938a25e87a28189b3
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T18:33:28Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 (models alternated: 1 opus, 2 sonnet, 3 opus, 4 sonnet, 5 opus, 6 sonnet)
**Converged:** Yes (iteration 6: no NEW finding after deduplication; no ASKED finding)
**Total findings:** 30 (0 BLOCKERs, 12 WARNINGs, 2 CONVENTIONs, 16 NITs)
**Fixed:** 7 actionable (plus 6 NITs taken) | **Deferred:** 6 actionable | **Asked (awaiting user):** 0

Scope: the PR base is the side branch android-shell-8046; reviewers diffed against origin/android-shell-8046. The
diff_hash above is taken against origin/main, the gate's default branch (as on every android-shell-8046 PR).

Rebase: after the loop, the branch was rebased from 96b4de158e onto origin/android-shell-8046 3bb6dddbbf (#10373,
slice F, merged; it touches ChatHost and push files, none of this branch's). No conflict; `git range-diff` shows every
commit's patch identical (`=`). Rerun on the rebased code head cf8b98d727 through queued-heavy: Gradle rc 0, 56 suites,
775 tests, 0 failures, 0 errors (ChatSearchTest included); `validation_log_run_or_skip` PASSED, hash=91419c8f35d1 (the
diff_hash above; it moved only because the base did), SCOPED pre-pr 497 tests, 496 pass, 0 fail, 1 skipped; subdir
audit exit 0. The figures under "Final validation" below are from before the rebase.

Final validation (6j), on head 0d65d3b6e6:
- Gradle `:app:testDebugUnitTest` through queued-heavy: rc 0, 55 suites, 767 tests, 0 failures, 0 errors;
  ChatSearchTest ran (14 tests).
- `validation_log_run_or_skip` PASSED for stack=typescript hash=b2283325bc3d (the diff_hash above). Its pre-pr is
  SCOPED (kosmos#9486): 497 tests, 496 pass, 0 fail, 1 skipped. CI is the full run.
- Subdir CLAUDE.md audit exit 0.
- Device check (android/evidence/search-8046/README.md): read-only AVD on 5600, no account signed in, on a10a9f181d
  (the code; later commits add only evidence and this file).

## Per iteration

- **Iteration 1 (opus):** 2 WARNING, 5 NIT. Fixed: W sent-while-searching line set before submit decided (now
  ChatSearch.sending inside the send, tested over Chat.submit's too-long, held and failed paths); W a newer reported ask
  dropped took the live ask's buttons (guards split: buttons on the live ask, asking line separately); NIT deny-only
  test could not fail (real naive control added); NIT answered question's reply dropped drew "answer here" (asking
  line now needs every person row after the ask); NIT view recomputed on each composer keystroke (remembered); NIT
  magnifier with no thread (hidden). NIT failed send hidden while searching: accepted as the iPhone, named in the plan.
- **Iteration 2 (sonnet):** 3 WARNING, 3 NIT. Deferred: W remount restoring a stale place (measured on device, ended
  search lands at newest: shots 08, 10); W send cancelled after the flag (the send runs on ChatPollers.scope, it does go,
  the line is true); W NoMatch over an empty list (no rows drawn, live region announces). NITs: the had holder
  (style), import order (file already loose), constants camelCase (matches Chat.maxMessage, Chat.tooLongLine).
- **Iteration 3 (opus):** 1 WARNING, 4 NIT. Fixed: W an ask on an earlier page made live by folding pages into rows
  (buttons and asking line now only where the latest read alone would draw them; tests with naive controls); NIT
  nothingMatches filtering again (reads the remembered view); NIT the cross a font glyph (drawn); NIT stricter-than-
  askingNow rule (documented as deliberate). Deferred: NIT no Compose UI test for Back order and remount (measured on
  device, shots 05, 08, 10).
- **Iteration 4 (sonnet):** 2 WARNING, 1 CONVENTION, 3 NIT. Fixed: W the bar and its Back handler outliving a cleared
  thread (search put away when the thread clears); CONVENTION BackHandler import out of order (moved). Duplicate: W
  remount (iteration 2). NITs: the had flag after rotation (harmless), earlier failed line hidden while the row is open
  (deliberate, tested), no Compose wiring test (iteration 3 duplicate).
- **Iteration 5 (opus):** 1 WARNING, 3 NIT. Fixed: W editing the words could raise a false "New messages" capsule
  (list keyed on the matched words, ChatSearch.needle; measured, shot 09); NIT keepsLast split into named parts; NIT
  comment said box, meant composer. Deferred: NIT TalkBack label said twice (the Back button's house pattern).
- **Iteration 6 (sonnet):** 2 WARNING, 1 CONVENTION (a confirmation: plan present, no drift), 2 NIT. All duplicates or
  confirmations: W remount (iterations 2, 4; measured), W earlier reset plus answers-8046 heads (plan's own follow-up);
  NIT remember on each poll (correct, comment accurate for the composer); NIT empty field closing on Search (the rule).

## Ledger

| # | Iter | Sev | Where | Finding | Status |
|---|---|---|---|---|---|
| 1 | 1 | WARNING | ChatScreen onSend | sent line set before submit decided | FIXED |
| 2 | 1 | WARNING | ChatSearch.view | newer reported ask dropped took live buttons | FIXED |
| 3 | 1 | NIT | ChatSearchTest | deny-only assertion could not fail | FIXED |
| 4 | 1 | NIT | ChatSearch.view | dropped reply drew answer here | FIXED |
| 5 | 1 | NIT | ChatScreen | view recomputed per keystroke | FIXED |
| 6 | 1 | NIT | TopBar | magnifier with no thread | FIXED |
| 7 | 1 | NIT | ChatSearch.view | failed send hidden while searching | DEFERRED (iPhone parity, in plan) |
| 8 | 2 | WARNING | ChatScreen key | remount stale place | DEFERRED (measured on device) |
| 9 | 2 | WARNING | ChatSearch.sending | cancelled send keeps flag | DEFERRED (send completes on poller scope) |
| 10 | 2 | WARNING | NoMatch | drawn over empty list | DEFERRED (no rows, live region) |
| 11 | 2 | NIT | ChatSearchBar | had holder style | DEFERRED |
| 12 | 2 | NIT | ChatScreen imports | order | DEFERRED, later FIXED (#16) |
| 13 | 2 | NIT | ChatSearch consts | camelCase | DEFERRED (house style) |
| 14 | 3 | WARNING | ChatSearch.view | earlier-page ask made live | FIXED |
| 15 | 3 | NIT | ChatScreen | nothingMatches refilters; cross glyph; rule comment | FIXED |
| 16 | 4 | WARNING | ChatScreen | bar outlives cleared thread | FIXED |
| 17 | 4 | CONVENTION | ChatScreen | BackHandler import order | FIXED |
| 18 | 5 | WARNING | ChatScreen key | false capsule on edit | FIXED |
| 19 | 5 | NIT | ChatSearch / ChatScreen | guard readability, comment | FIXED |
| 20 | 5 | NIT | ChatSearchBar | TalkBack label twice | DEFERRED (house pattern) |
| 21 | 6 | - | - | duplicates of 8 and the plan's answers-8046 follow-up | DUPLICATE |
