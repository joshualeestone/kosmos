# slotinuse-11414: an OpenAI or Claude account added without a name never takes a folder agents still name (kosmos#11414)

## Problem (measured, on the card)
`codex logout` and `claude auth logout` remove only the sign-in and leave the account's folder. Such a folder counts as
a free work folder, so the next account added without a name gets it, and the agents whose launch file names the folder
would run on the new account.

## Change
`openaiaccounts.nextWorkDir` and `accounts.nextWorkDir` take the `inUse(dir)` question of #11412, asked only about an
existing folder they would otherwise hand out. The three routes pass `accountFolderInUse('codex' | 'claude')`: the OpenAI
key add, the OpenAI sign-in, and Connect another Claude account.

## Kept
- A folder nobody names is still reused (a cancelled add leaves one).
- An account added WITH a name is unchanged: typing a signed-out account's own name is how a person puts it back.

## The advice on a signed-out account
`signedoutaccounts` said "add the key or sign in again". Without a name that now makes a new account beside it, and Sign
in again refuses an account with no sign-in left. It now says to add the account again with its own name, which lands in
the same folder (OpenAI, Gemini and Grok).

## Accepted
Claude has no such row, and "Connect another" takes no name. A Claude account signed out with `claude auth logout` in
its own folder has no way back on the screen; its agents have to be moved to another account. Before this change the next
Claude account, whoever's it was, took the folder. The row and the way back are kosmos#11422.
