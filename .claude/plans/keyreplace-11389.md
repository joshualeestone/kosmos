# kosmos#11389 slice 2a: put a new key on an existing Gemini or Grok key account (route + both CLIs)

**Posture:** production

## Problem
`kosmos accounts` tells the person "To fix it, add the key or sign in again in Settings > AI Models" for a Gemini or
Grok key account whose key is gone, but nothing can put a key on an EXISTING account: `POST /api/accounts/<p>/apikey`
refuses an existing account on purpose (it must never overwrite one by accident). Worse, Settings does not even draw
such an account: the board sends it apart (`unlistedAccounts`, #5948) and only `kosmos accounts` prints it. So the only
ways back were delete-and-re-add (the agents must be moved, the account's name is lost) or writing the key file by hand
(no live check, no step-up for a remote session).

## Change
- `server.js`: `POST /api/accounts/{gemini,grok}/key` `{ dir, key }` (`handleApikeyAccountReplace`). Refused before the
  key is checked or written: the default account (the person's own CLI home, as removeAccount refuses it), a folder that
  is not `~/.<provider>-<label>`, absent, a symlink or not a directory, a subscription sign-in (Grok auth.json, no key),
  a sign-in in progress. Then the key's shape (`keyProblem`), the provider's own live check (`validateLive`, the add
  route's), and `storeKey` (atomic, mode 600). Added to the remote step-up list (a key left on this computer), like the
  add route. No agent restart: on Windows the supervisor rebuilds the turn env every turn (#11407, slice 1); on the
  Mac the launcher reads the key file at every launch.
- `engine/accountkey.js`: the one copy of what the CLI verb decides and says (`target`, `body`, `answer`, `USAGE`),
  read by both CLIs. The account is named as `kosmos accounts` prints it (`accountline.accountName`), over the listed
  AND the unlisted accounts (the lapsed ones are the point).
- `install/kosmos` `cmd_accounts_key` and `tools/windows/kosmos-cli.js` `verbAccountsKey`:
  `kosmos accounts key <gemini|grok> "<account>" --stdin`. The key comes on standard input only, never as an argument
  (shell history, process lists); in bash it moves between steps on pipes, never an argument or an exported variable.
  A key is the person's: an agent is refused before anything is read or sent, by the marks `kosmos marketplace` uses.
  A terminal (no pipe) is refused rather than echoing a typed key.

## Guards added after review round 1
- Route: a request presenting an agent token is refused (403); a Grok auth.json in the folder, readable or not, is a
  sign-in (the add route's holdsCredentials rule); a fresh add claim (accountclaim CLAIM_FILE) refuses; the folder is
  looked at again after the provider's live check (an add, a sign-in or a sign-in file may have arrived), and a store
  failure answers without a path.
- CLIs, as `kosmos connect` (kosmos#6464): the key is sent only to a board the CLI can prove (Windows `secret: true`;
  bash: refused with no board token where the proof runs, and on an installed layout whose proof is gone). Windows:
  a PowerShell pipe is refused at once, a key over 4096 bytes is "too long", a key that stopped without ending is "may
  be cut short". Bash: the key goes stdin -> node -> a private mode-600 file (never a shell variable), the request runs
  in the background with the same interrupt cleanup as connect, and a timeout or cut is a maybe (exit 3). The refusal
  sentences live in engine/accountkey.js (`SAY`), so the two CLIs say the same words.
- A key saved without the provider confirming it (it could not be reached) says it is not yet known to work.

## Guards added after review round 2
- The key file is compared before and after the provider's live check (absent, or size and time): an add that ran
  start to finish meanwhile leaves no claim but a different key, and the replace then refuses (409) rather than write
  over it.
- The home and default compares are case-insensitive on Windows and go through the real path (a job may spell the
  home in another case, as signedoutaccounts' samePlace allows); the folder itself must still not be a symlink.
- A provider check that throws answers 502 "could not check that key ... nothing was changed".
- A lapsed SIGN-IN account (its auth.json gone, nothing left in the folder) can take a key and becomes a key account.
  Decided: with no credential left there is nothing a key overrides, and its agents need one of the two to work again;
  a sign-in file that is there (readable or not) is refused.
- The Windows CLI looks the account up before reading the key, in install/kosmos's order, and a missing engine module
  says the install looks incomplete.

## Guards added after review round 3
- "Agents use it from their next turn" is said only on Windows (the supervisor rebuilds a Gemini/Grok turn's env every
  turn, #11407 slice 1, so **this PR merges after #11407**). On a Mac or Linux a pane reads the key once at launch, so
  the board says running agents use it once they restart; the usage line makes no claim either way.
- A board whose walk of the agents' accounts was incomplete (`unlistedComplete: false`) does not get "there is no such
  account" for a name it cannot find: it may be missing, try again (as accountline says).
- The step-up test asks the gate itself (`needsRemoteStepUp`), with controls.
- Bash tests: the empty-key case expects the lookup's GET and no POST; a key over 4096 bytes is "too long"; no
  `kosmos-accountkey*` file is left in TMPDIR after a refusal or a send. Not covered by a test: the bash
  no-board-token refusal, which needs an installed-layout harness (kosmos_proof_runnable); `cmd_connect`'s identical
  refusal has none either. Left with kosmos#11413.
- The route's agent refusal is described as cooperative (an agent sending only the board token is not told apart), as
  /api/marketplace-setting is; the missing-runner sentence fits a key replace.

## Changes after review round 4
- One rule for "a folder Kosmos made for this provider's account": `isOwnAccountDir` on grokaccounts and geminiaccounts
  (directly inside home, `DIR_PREFIX` + a non-empty label), asked by forgetAccount, removeAccount AND the replace
  route, so the three cannot disagree. This replaces round 2's realpath/case-insensitive compare in the route
  (fail-closed and consistent: a folder spelled otherwise than the module spells it is refused by all three; Kosmos
  writes a job's account folder exactly as the module names it). Behaviour change for forget/remove: a bare
  `.grok-`/`.gemini-` folder (empty label, never one Kosmos makes) is now refused too.
- engine/accountkey.js counts a Windows folder spelled two ways (case, slashes) in `accounts` and `unlistedAccounts`
  as one account.
- Order, exactly: bash refuses a terminal stdin before the board lookup; Windows reads stdin after the lookup (a
  terminal reads as empty there). Both refuse; only the moment differs.
- The PR body states the dependency: merge after #11407. Before merge, CI's Linux and macOS runs of
  cli.accountkey-11389.test.js are read for their test count (not only the exit code), since this box cannot run them.

## Review round 5
- Fixed: the Mac/Linux "restart" sentence no longer prints a literal `<name>` placeholder; the pipe example reads the
  key from a file (`... --stdin < key.txt`), not a shell variable a child process could see.
- Not changed, with reasons: (a) merge order: Baron's pool orders this after #11407 (confirmed 12-17 12:53), and the
  PR body says so; (b) "an old 401 keeps the row rejected for 5 minutes after a replace": not so; both the Grok and
  Gemini row builders in GET /api/accounts return the row unchanged unless the observation verdict is "working", so a
  rejection never badges a key row; (c) one shared isOwnAccountDir for both modules: the two modules already mirror
  each other function by function, and the rule is three lines.

## Review round 6
- Merge order is now enforced by sequence, not only by the pool: this branch is rebased onto origin/main AFTER #11407
  merges, and the PR is opened only then, so the Windows "from their next turn" sentence never lands without the
  per-turn rebuild it describes.
- Fixed: isOwnAccountDir in grokaccounts.js moved above forgetAccount's doc comment; an unexpected throw after the body
  was read answers 500 "nothing was changed", not 400 "could not read that request".
- Not changed: (a) the CLIs read the full, live-checked GET /api/accounts to find the folder. That route's own rule is
  "every caller is a person pressing something, never a timer", which a key replace is; it is the read kosmos accounts
  makes, and the only place the lapsed (unlisted) rows are built, so a cheaper second listing would be a second account
  list that could drift. (b) No Windows test for the timeout and cut "maybe" exits: faking a timeout through the CLI's
  request layer would guess at its internals, and the branch is verbConnect's own (tested there).

## Review round 7
- A test pins the success sentence by platform (Windows: next turn; Mac and Linux: once restarted), so a later edit
  cannot drop the restart advice.
- A folder that is gone answers "its folder is gone ... add the account again", not "not a Kosmos account".
- Process, not code: before merge, read the macOS and Linux CI logs for cli.accountkey-11389.test.js and confirm 7
  tests RAN (not skipped); open the PR only after #11407 is merged and this branch is rebased onto origin/main.
- Notes not taken: no test of the in-progress sign-in refusal (it needs a live Grok sign-in started in the test; the
  check is one line shared with the add route); a smaller body limit (the add route uses the same default); mapping a
  404 from an old board (both CLIs ship with the board).

## Left for later, on purpose
- One bash helper shared by `cmd_connect` and `cmd_accounts_key` for "send a secret body to a proven board" (kosmos#11413). Not done
  here: this change was built on a Windows box where the install/kosmos happy path cannot run (the existing CLI tests
  fail the same way when forced to), so refactoring a working, security-sensitive `cmd_connect` unverified would be
  worse than the duplication. A Mac lane should do it, with the CLI tests.
- `grokaccounts/geminiaccounts.nextWorkDir` hands out an existing keyless `.<provider>-workN` folder as a free slot for a
  label-less add, and a lapsed account an agent still uses is exactly such a folder. The claim check here keeps the
  two routes from racing; whether nextWorkDir should skip a keyless folder that agents use was kosmos#11412, now fixed by #11419 (merged; this branch is rebased on it, nextWorkDir skips a folder its agents still name).

## Design choices
- A new route, not a `replace` flag on the add route: the add route's whole design is "never write into an existing
  account" (claims, label guards); a separate verb keeps that rule intact and reviewable.
- Refuse the default account: it is the person's own CLI home; Kosmos does not manage it (forget/remove refuse it too).
- The CLI matches by the printed name, so a person copies what `kosmos accounts` showed. Two accounts with one name are
  refused, never guessed.

## Not in this slice (2b)
Settings > AI Models drawing the lapsed key accounts (`unlistedAccounts`) with a Replace key button. Until then the
sentence "add the key ... in Settings > AI Models" is still not true for a lapsed account; 2b changes the page (and
its browser checks), so it is its own PR.

## Tests
- `server.keyreplace-11389.test.js`: a lapsed Grok account takes a new key (response never carries it); a Gemini key is
  replaced; a refused key stores nothing and keeps the old one; the default account, a foreign folder and an absent
  folder are refused WITHOUT the key reaching the provider (control: a real account does reach it); a subscription
  account is refused; a symlink is refused (POSIX only); a bad body is refused; both routes are in the step-up list.
- `engine/accountkey-11389.test.js`: name matching (lapsed, listed, by key ending, case), provider mismatch, none, two,
  default, subscription, an unreadable board, the body, the answers.
- `tools.windows-kosmos-cli-accountkey-11389.test.js` and `cli.accountkey-11389.test.js` (bash; skipped on Windows like
  every install/kosmos test): the happy path (board token only, the key never printed), an agent refused before
  anything is read or sent, the usage cases, a missing name, a refused key, and plain `kosmos accounts` unchanged.
