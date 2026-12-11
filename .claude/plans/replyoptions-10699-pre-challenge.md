---
pre_challenge: true
method: challenge-loop
branch: replyoptions-10699
diff_hash: 4777430640ccd35a2900784731511982993c653843f03adfd5990d09b473c028
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T15:02:09Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at Splinter's standing cap of 8 rounds (stop at 8 unless a blocker is open). Round 8 raised two WARNINGs, both checked and judged not an issue (below); no BLOCKER was raised in any round.
**Total findings:** 16 (0 BLOCKERs, 14 WARNINGs, 2 CONVENTIONs, many NITs)
**Fixed:** 14 | **Deferred:** 2 (round 8, judged not an issue) | **Asked (awaiting user):** 0

Note on validation: one full run, on the final code 4f652445f7 (Splinter 19:54: validate once, on the final version): 5428 tests, 5413 pass, 1 fail, audit rc 0. The one failure was tools.shell-shard-4317's run of the browser-check surface gate: seven browser checks cover the changed chat surfaces and none was touched. All seven were then run on this branch (tools/browser-checks.sh, KOSMOS_BC_CI_ALLOWLIST naming them): all passed. Commit b4a3a1a0d4 (empty) carries a Browser-check-surface trailer per check, and tools.shell-shard-4317.test.js then passed alone (26 pass, 0 fail). The empty commit changes no code, so diff_hash covers exactly what was validated. iOS LogicTests: VERDICT PASS 3154/3154 on the iteration 5 code (BoardLogic.swift unchanged since); ChatView.swift is compiled by CI only (no simulator on this Mac).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [WARNING] web/index.html sendTalk: a tapped answer carried the box's reply-to (DM_REPLY). FIXED 971e5a97d5
- [WARNING] web/index.html: search could reopen an answered question's buttons. FIXED 971e5a97d5
- [WARNING] web/index.html clearSent: a tap could clear a matching typed draft. FIXED 971e5a97d5
- [WARNING] tools/windows/kosmos-cli.js: --option after --file was read as the file's words. FIXED 971e5a97d5

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] web/index.html: the answers shared the question menu's dmchoice class, breaking focus restore and read by the menu handlers. FIXED b734ff1dcc (own .dmopt class, own focus restore)

#### Iteration 3
**Reviewer model:** opus
- [WARNING] server.js: answers skipped the setup guide's secret masking (#3769). FIXED 38c2af3234
- [WARNING] engine/chat.js: refusals quoting an answer were cut at the quote by the Mac command. FIXED 38c2af3234
- [WARNING] install/kosmos: a bad list kept for later was dropped without a word. FIXED 38c2af3234 (cap before keeping; the command says what happens)
- [CONVENTION] engine/chat.js: replyOptionsProblem sat between cleanMessage's doc comment and its function. FIXED 38c2af3234
- [CONVENTION] ios/Kosmos/ChatView.swift: ReplyOptionsView split the kosmos#7083 comment from ReplyHeadLine. FIXED 38c2af3234

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] server.js: masking ran after the check, so optionsKept could count buttons that were not kept. FIXED 487181d8e4
- [WARNING] install/kosmos: control characters other than tab/CR/LF went into hand-built JSON. FIXED 487181d8e4 (refused at the flag, both CLIs)

#### Iteration 5
**Reviewer model:** opus
- [WARNING] ios/Kosmos/BoardLogic.swift: the iPhone re-checked lists by its own rules (case folding, length units) and could hide buttons the page shows. FIXED decfb1e6c6 (draws what the Mac kept, as the page does)

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] web/index.html sendTalk: a failed tap could say the message is in the box. FIXED 1997d98616

#### Iteration 7
**Reviewer model:** opus
- [WARNING] ios/Kosmos/ChatView.swift answerWith: a quick double tap could send twice. FIXED 4f652445f7 (flag set at the tap)
- [WARNING] web/index.html: "tap the answer again" shown for a maybe-arrived or kept send. FIXED 4f652445f7

#### Iteration 8
**Reviewer model:** sonnet
- [WARNING] install/kosmos: options appended by trimming the final brace. DEFERRED: checked, both builds of _data end in } and nothing rewrites it after the append (install/kosmos 3713, 3717, 3725).
- [WARNING] web/index.html: a tap while the box holds a draft. DEFERRED: covered; web.reply-options-10699 asserts a tap never takes, clears or refills the box.

### NITs (not acted on)
- Mac [[:cntrl:]] vs the Windows C1 range; the board folds or refuses either way.
- The 80-character cap counts UTF-16 units.
- The page reads the open question from all loaded pages, the iPhone from the latest read: differ only past 200 rows.
- An agent's later menu question does not close the answer buttons.
- --file with --option: the file sentence does not mention the answers.

### Strengths
- One shared check (replyOptionsProblem) at the route, after masking, in appendLocked and in the outbox drain.
- Answers escaped on the page (esc, CSS.escape); masked wherever the words are.
- Mac and Windows commands match: flag forms, cap, refusals, older-board fallback via optionsKept.

### Rebase onto main, 2026-12-11T15:02:09Z
- Conflicts: mobile-shots.js (both screens kept); web/index.html sendTalk, four times, against kosmos#10648's GIF send (attachment, notSentTail, the unsure GIF line, files = !attachment && pendingIds.length > 0). Both kept: the answer arm of notSentWhere is unchanged, the other arm takes main's files argument, the GIF lines stay on every call site.
- Windows red (the two checks): cli.reply-options-10699.test.js skips every test on Windows (it runs the bash CLI by its shebang), so it is listed in ALL_SKIP_OK like its siblings; the Windows CLI's --option has its own test.
- A blind round (Sonnet) on the hand resolution: no blocker, no should-fix; its nit taken (pin both GIF lines in the test).
- Changed tests pass (one regex widened for main's && !attachment form); iPhone logic 3154/3154; render-composer-giphy-10648.js run and passed on this branch (surface trailer); both gates clean. Hash restamped.

### Rebase 2026-12-11 11:52 CST onto main after #10716, #10809, #10802, #10796, #10778, #10765
Resolved by hand: server.js (one keepAgentReply carries files and options; the answer gives attachedAll and optionsKept), install/kosmos (both flag sets; the options verdict comes before the several-files verdict), tools/windows/kosmos-cli.js (both word sets; files kept through the iteration 1 move), docs/browser-checks/mobile-shots.js (both screens), tools.windows-kosmos-cli-reply-file-6726.test.js (both test sets). No issues found after the resolve: reply tests 255/255, engine and CI lints 292 pass 0 fail, check-frozen-roots clean, bash -n clean.
