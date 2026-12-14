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

## Weakest premise
On a run that meets this question, Claude's own first-message path is not exercised; a build that broke only Claude's first message would pass that run. For 0.8.60 that path was shown on 12-12 (the same board answered "ready"). If Claude Code shows this question on most new folders from now on, the fix is a gate account whose CLAUDE.md has no imports, set up by the machine's owner.

## Tests (tools/test-staging-agent-online-check.sh)
- Claude on the question, OpenAI answered: exit 0, "PASS (Claude first message NOT tested)".
- Claude on the question, OpenAI wedged or on a usage limit: exit 2.
- The same words on the OpenAI arm too: exit 2 (OpenAI refused, no arm answered).
- Control: a near miss of the sentence stays a refusal (exit 1).
- Pin: the gate's sentence equals engine/status.js IMPORTS_BECAUSE.
- The cases use a board that sends reason codes (#9701), as every promoted board does; on an older board the words "its folder" read as the trust prompt, a refusal.
- Mutants: the check removed, 4 red; the pass without OpenAI, 3 red.

## After merge
0.8.60 promotes from a tools worktree at da3b52ee02 plus only this commit (Splinter 18:59), named in the GO.
