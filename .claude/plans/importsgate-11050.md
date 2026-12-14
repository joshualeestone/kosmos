# importsgate-11050: the promote gate's Claude arm and Claude Code's external imports question

Card: kosmos#11050 (claimed: barondraxum). Routed by Splinter 18:53 CST 12-13; the call is on the card.

## What broke (measured 12-13 18:39 CST)
The 0.8.60 promote rerun on the build Mac refused (PROMOTE_RUN_EXIT=21): the gate's Claude agent stopped 180 s at Claude Code's "Allow external CLAUDE.md file imports?" question, which the board reported as needs_you with the words "it is asking whether its instructions may import files from outside its folder". The gate read that as a first-run wedge (exit 1, do not promote). The question comes from the four @imports in that Mac's ~/.claude/CLAUDE.md, which is also the .claude/CLAUDE.md of the home folder, an ancestor of every agent folder. Kosmos never answers this question itself, by design (#6063); #8039 shows it on the agent's card. A control run of the gate alone reproduced it. The same gate on the same 0.8.60 board passed both Claude steps on 12-12.

## The call
- The Claude arm gets its own verdict (return 4) when the board says it is waiting on that question, matched on the board's own sentence (engine/status.js IMPORTS_BECAUSE). It is reported and never answered.
- The gate passes (exit 0) on it only when the OpenAI arm came online and answered its first message on the same run; the verdict line says Claude's first message was not tested. Otherwise it is cannot-tell (exit 2).
- Every other first-run question stays a refusal; the trust prompt first of all. The OpenAI arm is not excused for the same words.

## Rejected
- The gate answering the question for its own throwaway folder: that tests something Kosmos is designed never to do, and writes a file the board writes.
- Pointing the gate at another account: account-g's agents were each asked once by a person, so a new folder meets the same question.
- Removing the @imports on the build Mac: strips the fleet rules from every agent and hides what a customer with imports sees.

## Review 1
- The imports verdict now comes after the fallback check: on an account the check fell back to, the question stays cannot-tell (exit 2), as before this change.
- A test for idle on one poll, then the question: never a pass (exit 2).
- The script comment says why an older board never reaches the verdict.
- Deferred: a distinct exit code for "passed, Claude first message not tested". The verdict line is printed in the promote log the release owner reads before saying served, and a new code changes the contract of four callers (promote-channel, promote-run, win-staging-verified and the hand check).

## Review 2
- promote-channel's summary for a gate exit 0 no longer says both agents answered when the gate's verdict reads "PASS (Claude first message NOT tested)" (queue path); with a hand-set gate command it points at the gate's verdict line. Test in test-staging-channel-2036.sh; mutant (detection removed) red.
- A test that a board without reason codes reads the imports words as the trust prompt (exit 1).
- The imports-both case now also expects its own cannot-tell sentence.
- Deferred to kosmos#11061: a board reason code for the imports question, so the gate matches a code rather than the sentence. It needs an engine change, which the 0.8.60 board does not have.

## Review 3
- A test ties the sentence promote-channel looks for to the gate's own `say` line and to promote-channel's grep; a mutant rewording the gate's line goes red.
- The distinct exit code for an untested Claude pass was raised again; still deferred as in review 1. promote-channel is the gate's only caller (promote-run runs promote-channel; win-staging-verified only names the gate in a comment), and it now says the pass was not a Claude test.

## Review 4
- Narrowed: the imports question is excused only on a reason-coded board and only where the account's own CLAUDE.md or the home folder's ~/.claude/CLAUDE.md has an @ import line. With neither, the build raised it itself, and that is a refusal (exit 1). A build that adds imports to the agent's own folder on a machine with no home imports is refused; on the build Mac (home imports present) it would still pass, which kosmos#11063 closes.
- kosmos#11063 filed: a gate account and an agent folder outside the home folder, so the Claude arm is tested on the build Mac again. Measured there: only ~/.claude/CLAUDE.md has imports (4); the account-d, -e and -g folders have no CLAUDE.md.
- A test for Claude online with the question on the OpenAI arm only: PARTIAL (3), not excused.
- Deferred: teeing promote-channel's hand-set gate command path. Its summary there already says Claude may not have been tested, which is the safe direction; that path is for tests and hand runs.

## Review 5
- The import-line match is tightened to what Claude Code reads as an import: a line that is only @<path>, the path holding a / or ending .md, outside a ``` fence. The refusal fixture now holds an email, an @ mention and a fenced import, so a looser match turns that case red (mutant: fence skip removed, red). Checked against the real ~/.claude/CLAUDE.md on the build Mac and on this Mac: 4 import lines found in each.
- The exit-code and prose-grep warnings repeat reviews 1 and 3 (deferred; pinned by test).

## Review 6
- The home file is read from the board's home (AGENT_WORKFORCE_HOME first, as engine/importsfrom.js), and the account arm falls back to the home .claude when the board names no account folder. Tests: an account whose own CLAUDE.md imports a file with a home that imports none (pass, untested); the board's home importing while HOME does not (pass, untested). A mutant for each arm reddens its own case.
- The match is described as a deliberately narrower subset of Claude Code's import syntax (an inline import is not counted, which can only refuse).
- Not taken: engine/importsfrom.js fromHomeInstructions as the rule. It answers whether the files listed on the agent's screen come from the home file, to word the card; it says no for an account that is the home .claude or whose own CLAUDE.md imports, because Claude Code's wording there was never measured. The gate asks whether this machine's own instructions explain the question at all, and in both those cases they do. Refusing there would refuse the 0.8.60 rerun, whose gate uses the home .claude.
- Residual, named: an agent folder outside the home folder does not read the home file, and the gate does not check where the board put its agent. With home imports present and none in the account, such a question would be excused. The board puts its agents in AGENT_WORKFORCE_WORKERS, which defaults to <home>/work/workers (engine/store.js workersRootFor); on the build Mac that folder is under the home folder.

## Weakest premise
On a run that meets this question, Claude's own first-message path, and any Claude first-run step after that question, is not exercised; a build that broke only Claude's first message would pass that run. For 0.8.60 that path was shown on 12-12 (the same board answered "ready"). If Claude Code shows this question on most new folders from now on, the fix is a gate account whose CLAUDE.md has no imports, set up by the machine's owner.

## Tests (tools/test-staging-agent-online-check.sh)
- Claude on the question, OpenAI answered: exit 0, "PASS (Claude first message NOT tested)".
- Claude on the question, OpenAI wedged or on a usage limit: exit 2.
- The same words on the OpenAI arm too: exit 2 (OpenAI refused, no arm answered).
- On a fallback account: exit 2. Idle, then the question: exit 2.
- Control: a near miss of the sentence stays a refusal (exit 1).
- Pin: the gate's sentence equals engine/status.js IMPORTS_BECAUSE.
- The cases use a board that sends reason codes (#9701), as every promoted board does; on an older board the words "its folder" read as the trust prompt, a refusal.
- Mutants: the check removed, 4 red; the pass without OpenAI, 3 red.
- yarn test:pre-pr passed (772 pass, 0 fail); the whole gate test file passed (166 checks) before review 1.

## After merge
0.8.60 promotes from a tools worktree at da3b52ee02 plus only this commit (Splinter 18:59), named in the GO.
