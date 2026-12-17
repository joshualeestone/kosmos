# reauthstage-11417: Sign in again on one OpenAI account must not delete another account's folder (kosmos#11417)

## Problem (measured on main 6508b7a706)
Signing in again to a ChatGPT account stages in a temporary folder from `nextWorkDir`. That also offers an existing
`.codex-workN` with no `auth.json`, which is what `codex logout` leaves: the account's folder, conversations included.
The clean-up then removed the staging folder whole without asking whether Kosmos had made it, on success and on failure.

## Change (engine/openaiaccounts.js)
1. A sign in again stages only in a folder it created itself: a non-recursive mkdir that must succeed; a slot that is
   already there is skipped.
2. The clean-up removes a folder whole only when this sign-in made it (`madeDir`), for a sign in again too.

A new sign-in is unchanged: it may still take a signed-out folder, and its clean-up removes only `auth.json`.
Taking a folder agents still name is #11414, after #11412.

## Tests (engine/openaiaccounts.chatgpt-reauth-2584.test.js)
Two signed-out folders and a sign in again to a third account that works, fails, is cancelled, times out, and where the
board is killed in the middle and a new one signs in again. Each fails on main because the files are gone.

## Accepted
A board killed in the middle leaves its own staging folder behind, as before. The next sign in again now skips it
instead of reusing it; a new account can still take it if it holds no sign-in.
