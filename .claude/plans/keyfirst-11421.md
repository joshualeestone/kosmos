# keyfirst-11421: ask OpenAI about a new key before making its account

Card: #11421. Built on slotinuse-11414 (#11414), which is built on #11419.

## Problem (measured on the card)
`addWithKeyLive` made the account's folder, then asked OpenAI about the key (up to 8 seconds), then deleted the folder
if the key was refused. During the wait the account was listed and an agent could be moved to it, so a refused key left
that agent pointing at a deleted folder.

## Change
- `addWithKeyLive` asks OpenAI first and makes the account only if the key is not refused. Nothing is undone any more,
  because nothing is made early.
- `keyVerdict(key)`: what OpenAI says about a key, taken out of `checkLive` unchanged, so both read one answer.
- `keyAddRefusal`: the refusals that need no network (key shape, runner, name), asked before OpenAI and again when the
  account is made, since a name can be taken during the wait.

## What else changes
- A key that Codex itself refuses has now been checked with OpenAI first. Before, it was not sent.
- A refused key no longer clears the typed name of a signed-out account it was added under.
- The "is this folder in use" question of #11414 is now asked after the wait, so it is fresher.

## Not changed
- Which keys are accepted: only OpenAI's `invalid_api_key` refuses; a restricted key or an unreachable OpenAI is accepted.
- The ChatGPT sign-in, and signing in again (#11417).

## Weakest part
Two adds of the same key at once both reach OpenAI and can both be added in different folders, as before this change. And if Kosmos
starts replacing its Codex program during the wait, the add can fail with a plain error; adding again works.

## Done when
- No agent can be moved to a new OpenAI account before its key is accepted (route test, fails on the old order).
- A refused key leaves no folder, and leaves a signed-out account as it was.
