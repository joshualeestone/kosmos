# lapsedslot-11412: a label-less Gemini/Grok add never takes a lapsed account's folder

Card: kosmos#11412 (found in review of #11389 slice 2a). Owner: Baron Draxum.

## The problem
`geminiaccounts.nextWorkDir` and `grokaccounts.nextWorkDir` hand out an existing `~/.<provider>-workN` folder with no
key (and, for Grok, no sign-in) as free, so a cancelled add's empty folder stays reusable. A key account whose key lapsed
has exactly that shape while its agents still name it. A label-less key add could land there: the add unlinks the
folder's `.kosmos-name` (the old account loses its name) and the lapsed account's agents start running on the new key,
which may be another person's.

## The change
- `nextWorkDir(exclude, inUse)` in both modules: an optional `inUse(dir)` is asked only about an EXISTING keyless folder;
  true skips it. A folder that does not exist is never asked about, so a fresh slot is always available.
- `server.js` `accountFolderInUse(runner)`: built from `agentsByAccountWalk(runner)`, the same fail-closed walk the
  disconnect/remove routes use through `enumerateAgentsOnAccount`. One walk per request, read lazily (only when a
  keyless folder comes up). An incomplete walk counts every such folder as used.
- Passed by the label-less key-add route (`handleApikeyAccountStore`) and by the Grok subscription sign-in
  (`startGrokLogin` -> `resolveFreshGrokDir`), which picks its slot with the same `nextWorkDir` and has the same hole.

## Decisions
- The predicate lives in the caller, not the module: the agent walk is server state, and the engine modules have no
  roster. The modules stay usable without it (no `inUse` = old behaviour), so their own tests are unchanged.
- Only the runner's own agents count: a Grok agent can never hold a Gemini folder (the walk is per runner already).
- Out of scope, left as is: an explicit-label add already refuses a folder holding credentials, and naming a lapsed
  folder on purpose is the person's choice; a folder deleted by hand while agents name it is the existing
  `afterAccountGone` path (create.js), not this card.
- OpenAI and Claude are out of scope: their `nextWorkDir`s reuse a credential-less folder the same way, but whether any
  real path leaves one in that shape with agents still on it is unmeasured. Filed as kosmos#11414 (unclaimed).
- Cost of failing closed: while the agent walk is incomplete, every existing keyless folder counts as used, so each
  label-less add takes a fresh `workN` and cancelled-add folders are not reused until the walk reads complete again.
  That is the safe side (bounded at 500 slots); a growing set of `workN` folders on such a board is this, not a new bug.
- Weakest premise: that a launch file's configDir is the only way an agent names an account folder. It is what
  `enumerateAgentsOnAccount` already relies on for disconnect and remove, so this card does not widen that trust.
  Two more limits it shares with those routes, accepted: the walk is one snapshot per request, so an agent created on
  a keyless folder between the walk and the claim is not seen; and folders are compared by `path.resolve`, so a
  configDir reaching the folder through a symlink or another letter case does not match.
- A lapsed key folder that NO agent names is still reused, and the add still drops its name. That is the #3566 design
  (a reused slot must not hand the new account an earlier name, pinned by "#3566 store: a reused slot does not hand
  the new account an earlier account's display name"); with no agent on it, nothing runs on the wrong key.
- Cost: the Grok sign-in start now reads the agent walk synchronously when an existing keyless folder comes up, the
  same blocking read the disconnect and remove routes already make; a fresh slot costs nothing.
- A Grok "sign in again" (reauth) passes no label and keeps its own account folder, so `inUse` never applies to it.

## Tests
`server.lapsedslot-11412.test.js`: Gemini and Grok adds skip a lapsed folder an agent names and keep its name; CONTROL a
keyless folder no agent of that runner names is still reused; the engine `inUse` contract (asked only about an existing
keyless folder, true skips, false keeps the reuse). A label-less Grok subscription sign-in through the route skips the lapsed
folder too (skipped on Windows, where the stand-in grok, a shell script, cannot run). Mutants: without the key-add route
passing `inUse`, the two add tests fail; without the sign-in route passing it, the sign-in test fails.
