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
`signedoutaccounts` said "add the key or sign in again". That no longer brings the agents back: a new account never takes
their folder, the Gemini and Grok forms and the ChatGPT sign-in send no folder name, and Sign in again refuses an account
with no sign-in left. It now says to move the agents to another account, which works for OpenAI, Gemini and Grok (one
test each). This replaces the sentence agreed in `signedoutacct-5948.md`; that plan's reason for naming no folder stands.

## Accepted
- Only an OpenAI key added with the folder's own name goes back to a signed-out account. No Gemini, Grok or ChatGPT
  sign-in does, so those agents have to be moved. A "Sign in again" for them is the step after kosmos#11422.
- Claude has no such row, and "Connect another" takes no name. Its row and the way back are kosmos#11422. Before this
  change the next Claude account, whoever's it was, took the folder.
- A folder that is gone altogether (deleted by hand) while agents still name it is not asked about, as in #11412. Asking
  there too would leave no free folder at all whenever the agents' jobs cannot all be read, since every folder then
  counts as in use. The same holds for a Claude folder left by a cancelled add: while the walk is incomplete it is
  counted as in use, so each add makes a new folder and those leftovers are not reused until the walk reads again.
- The question sees the open Kosmos's agents only, and not removed ones: the limit of the shared walk #11412 and the
  disconnect guards use. Filed as kosmos#11426.

## Not changed
Sign in again for ChatGPT takes its temporary folder from the same place, but uses only one it makes itself (#11417), so
it never holds a signed-out account's folder.
