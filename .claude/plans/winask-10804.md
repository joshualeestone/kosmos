# winask-10804: agents offer a choice as reply buttons; Windows agents told there is no question tool

Card: kosmos#10804 (claimed by Homer). Addresses, does not close.

## Problem

Measured on a real Windows PC, 2026-12-11, on 0.8.58: a Windows agent runs Claude Code in its SDK mode, where the
question tool does not exist. An agent told to "ask with the question tool" hunts for a tool that is not there, and a
person with both kinds of computer may wait for buttons that never come.

## What already exists

#10719 (kosmos#10699 part 2, served in 0.8.59) gives every agent, on every system and provider, answer buttons on a
reply: `kosmos reply --option "<answer>" ... "the question"` (up to 6 answers of up to 80 characters; a tap sends that
answer as the person's message).

## Change

- `engine/defaults.js`, section "Answering the person who messaged you": one sentence ending its first paragraph on
  every platform ("To offer a choice, add `--option "<answer>"` per answer: each is a button."); on win32 only
  (`onlyOn`), one line that there is no question tool to look for. `DOCTRINE_VERSION` 66 with log entry 66.
- `engine/defaults.test.js`: v66 fingerprints for darwin, linux, win32.
- `engine/doctrine-past.js`: regenerated with `node tools/doctrine-past.js` (from origin/main's table).

## Decisions

- All three platforms change, not only win32. A Windows-only change leaves the darwin and linux blocks byte-identical
  to v65; the table generator then relabels those rows v66 and the released v65 rows vanish (the version test goes
  red). Rejected: special-casing the generator. Mac and Linux agents gain a way to ask that reaches the phone too.
- One sentence, no limits named: #8735's brief ceiling is 42,500, and Linux CI measures main's pm at 42,410 (this
  box's estimate runs 126 lower). A first 181-character paragraph measured 42,591 on Linux CI and failed. The sentence
  is 75 characters in the Mac form: about 42,485 on Linux, 15 to spare. `kosmos reply` refuses past six answers or 80
  characters and says so.
- Weakest part: an agent needing a choice has to read this section at that moment; the `kosmos reply` usage line names
  --option too.

## Done means

1. A Windows agent that needs a choice offers buttons instead of looking for a missing tool (this PR, once served).
2. Seen once on a real Windows PC: per Splinter (12-11 16:48), the next REAL yes-or-no question Homer has for Josh
   after this is served goes out with `--option`, and the card records what he saw and pressed. No test message.

## Validation

- defaults/doctrine/instruction tests + create.brief-size-8735 + answering-once-8735 + briefsize-8663: 428 tests, 0 fail.
- Every test file naming #8735, the block, DOCTRINE_VERSION, doctrine-past or "messaged you" (37 files) plus
  fixture-discipline and no-name-refs: 1,096 tests, 952 pass, 0 fail, 144 skipped (other platforms).
- `win32codexreply.e2e` fails identically on unchanged 0.8.59 main on this box (no signed-in Codex home): box-local.
- Review: 4 blind rounds. Round 1: 2 nits (fixed). Round 2: nothing. Round 3 (after the local size-guard fix): nothing
  real. Round 4 (after Linux CI's size failure, one sentence): nothing real; one nit left (the sentence does not say a
  tap comes back as the person's message), kept for the character budget.
