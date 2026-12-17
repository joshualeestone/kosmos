# bedrockfix-9760: Bedrock 1b follow-ups (Mona's design reviews and Josh's 12-17 simplification)

Built on bedrock1b-9760 (PR #11380). Its PR opens after #11380 merges: rebase onto main, run the challenge loop,
then open it. Fleet Builders tasks 83 and 85.

## What it carries

- Mona's six faults from her 12-17 pictures (card #9760, 14:44 UTC): the phone model menu fits, the memory size reads a
  `us.anthropic.` model id, the Bedrock sign-in wording, the move sentence per provider, a short Bedrock account line,
  the Add screen naming switched-on vendors (8e4a045e3c, 76c09c850e, b557a36746, 7385d906bd, 34da089510, 87377b63f1).
- Josh, 12-17 10:21: "absolute simplification so we're not showing extra things or offering up extra things unless
  it's somehow vitally important to the use of the application." Mona's pass on #9760, all seven cuts (ac7a50beea):
  - Add form: the profile with one line ("Use one that can only reach Bedrock. Your agents can do whatever it
    allows."), the region, Add. No intro, no single sign-on line, no name field, for Bedrock only.
  - Saved: a check mark and "AWS Bedrock account saved". A check that could not run keeps its question mark and reason.
  - Account row: "Set up". Agent page: no "AWS checks the sign-in" line; the model block and the restart line are
    hidden for a Bedrock agent (one model, already in bold on the Runs on card).

## When addintro-9760 merges first (Mona, card #9760 16:36 UTC)

addintro-9760 removes the Add dialog's intro sentence and its constants (`ACCT_ADD_INTRO`, `ACCT_ADD_INTRO_MUSE`,
`acctAddIntroWin`). On the rebase, take its side in web/index.html, and also delete what this branch added for that
sentence, which merges without a conflict and could never run afterwards:
- `function acctAddIntroCompat(text)`;
- the block beginning "#9760: the Add screen's sentence names the vendors whose switch is on" in the compat paint;
- `compatIntro` and its use at the end of `museAsk`;
- and any test or browser check that reads them (search for `acctAddIntroCompat` first).

## Tests

render-glm-add-7206 (in full), web.made-before, engine/anthropiccompat-7206, and the page tests that lift the code
they name (search each changed function's name in the tests before the push).

## Weakest premise

That nothing on the agent page needs the model block for a Bedrock agent. Mona's 12-17 pictures show the page works
without it; a later Bedrock model choice (more than one model per account) would bring it back.
