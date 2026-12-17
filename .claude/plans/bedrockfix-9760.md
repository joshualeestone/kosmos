# bedrockfix-9760: Bedrock 1b follow-ups (Mona's design reviews and Josh's 12-17 simplification)

Rebased onto main after PR #11380 (bedrock1b-9760) and PR #11400 (addintro-9760) merged. Fleet Builders tasks 83
and 85.

## What it carries

- Mona's faults from her 12-17 pictures (card #9760, 14:44 UTC): the memory size reads a `us.anthropic.` model id,
  the Bedrock sign-in wording, the move sentence per provider, a short Bedrock account line. Two of her six are gone
  rather than fixed: the phone model menu (the model block is now hidden for a Bedrock agent, so its CSS went too) and
  the Add screen naming switched-on vendors (#11400 removed that sentence).
- Josh, 12-17 10:21: "absolute simplification so we're not showing extra things or offering up extra things unless
  it's somehow vitally important to the use of the application." Mona's pass on #9760, all seven cuts (ac7a50beea):
  - Add form: the profile with one line ("Use one that can only reach Bedrock. Your agents can do whatever it
    allows."), the region, Add. No intro, no single sign-on line, no name field, for Bedrock only.
  - Saved: a check mark and "AWS Bedrock account saved". A check that could not run keeps its question mark and reason.
  - Account row: "Set up". Agent page: no "AWS checks the sign-in" line; the model block and the restart line are
    hidden for a Bedrock agent (one model, already in bold on the Runs on card).

## A Bedrock account's folder name

The Bedrock form has no name field, so an add with no name is stored under its profile and region
(`.kosmos-bedrock-<profile>-<region>`); otherwise every Bedrock account would be "main" and a second could never be
added. The same profile and region again is refused with a sentence that does not ask for a name. A named add (from
the command line) keeps its name.

## Tests

render-glm-add-7206 (in full), web.made-before, engine/anthropiccompat-7206, and the page tests that lift the code
they name (search each changed function's name in the tests before the push).

## Weakest premise

- Two profiles whose names differ only in what the folder name drops or folds (`a.b` and `a-b`, or `Prod` and `prod`:
  AWS profile names are case-sensitive, folder names here are lowercased) share a folder name, so the second is
  refused as already added. Profile names like that are rare; it can still be added from the command line with a name.
  The folder name stays short: the profile is capped at 64 characters before it is named, so at most about 90.
- That nothing on the agent page needs the model block for a Bedrock agent. Mona's 12-17 pictures show the page works
without it; a later Bedrock model choice (more than one model per account) would bring it back.
