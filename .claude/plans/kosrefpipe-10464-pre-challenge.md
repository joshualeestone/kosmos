---
pre_challenge: true
method: challenge-loop
branch: kosrefpipe-10464
diff_hash: 50d62a8fe5bd7139c0b51c61d404dbc5aeaf505b9489fed9181a1971aefe289c
validation: pre-pr.sh PASSED on fa37f30275 (6561 pass, 0 fail, 02:20 CST)
subdir_audit: engine/kosmosrefused.js, engine/kosmosrefused-10464.test.js, engine/kosmosrefused-10454.test.js, .claude/plans/
timestamp: 2026-12-08T11:25:57Z
iterations: 8
converged: false
---

# kosmos#10464: the refusal notice reads two more shapes, and refuses what bash reads differently

Stacked on kosrefused-10454 (#10465). Every change is in kosmosCallOf's reading of a refused command: it may name a
kosmos subcommand only when bash would run nothing but kosmos. A missed notice is acceptable; a false one is not.

### Iteration 1 (Opus)
- [BLOCKER] a quoted "<<E | head" was taken for a heredoc, hiding a following command. FIXED: heredocAt finds << outside quotes only.
- [WARNING] a quote closing inside the tag line's redirection; [WARNING] a command after the first closing tag. FIXED (both also on the base; noted on #10465).
### Iteration 2 (Sonnet)
- [BLOCKER] a commented-out << opened a heredoc bash never opens. FIXED: no heredoc after an unquoted # at a word start.
- [BLOCKER] CRLF: the tag is E\r to bash. FIXED: a carriage return is not read.
### Iteration 3 (Opus)
- [BLOCKER] a quote after the pipe carried the line past a newline (bash ran it). FIXED: no quote, backslash or $ in a filter stage; $'..' not read.
- [BLOCKER] exponential backtracking in the tag-line regex (also on the base; fixed there too as #10465 iteration 9).
- [WARNING] no-break space splits words in JS, not bash. FIXED. [WARNING] two heredocs on one line. FIXED.
### Iteration 4 (Sonnet)
- [BLOCKER] an unquoted tag's body: backslash-newline is joined before the tag compare, so the body closes early. FIXED: an unquoted body holding $, a backtick or a backslash is not read.
- [WARNING] $(..) runs in an unquoted body. FIXED by the same rule.
### Iteration 5 (Opus)
- [BLOCKER] filter arguments unchecked (`| head ~/.ssh/id_rsa`). FIXED: options and counts only.
- [WARNING] redirections to a file read. FIXED: only fd and /dev/null, taken out first; any other < > refused.
- [WARNING] BASH_ENV and the like before kosmos. FIXED (made an allowlist in iteration 6).
### Iteration 6 (Sonnet)
- [BLOCKER] the redirection strip's \s boundary ate a newline, joining two lines. FIXED: space or tab only.
- [WARNING] quoted assignment names; [WARNING] the run-first denylist leaked. FIXED: assignments read as written, by allowlist.
### Iteration 7 (Opus)
- [BLOCKER] an escaped \>& hid a background &. [BLOCKER] ${..} subscripts run substitutions. [BLOCKER] KOSMOS_HOME picks the node the launcher runs. All FIXED (all three also on the base).
### Iteration 8 (Sonnet, the cap)
- [WARNING] the trim and the stage split used JS \s. FIXED: space, tab, newline only.
- No blocker. Every shape agents write still reads: a quoted-tag heredoc alone, with >/dev/null 2>&1, or with | tail -n 3; | head -n 20; a quoted > or | in text; task add with --who.

### Final Ledger
- Stopped at the 8-round cap, converged: false. Round 8's one warning is fixed with tests; no ninth round.
- Mutants: every fix had a deliberately broken version run against the tests; each turned a test red except three, stated as equivalent or subsumed: $-quote check (covered by the quote checks), raw-vs-unquoted assignment test (the allowlist reads raw text), and a per-stage whitespace check (removed as redundant).
- Changes the base's behaviour on purpose: '<<E >>log.txt' and 'X=1 kosmos accounts' now read as null.
- Tests: 37 pass across kosmosrefused-10464, kosmosrefused-10454 and the server test.
- Rebased onto main a4ac847306 after #10465 merged (a4ac847306): clean; per-file patch ids equal the reviewed ones; the three refusal test files pass on the new base.
