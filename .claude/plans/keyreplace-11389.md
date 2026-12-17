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

## Left for later, on purpose
- One bash helper shared by `cmd_connect` and `cmd_accounts_key` for "send a secret body to a proven board". Not done
  here: this change was built on a Windows box where the install/kosmos happy path cannot run (the existing CLI tests
  fail the same way when forced to), so refactoring a working, security-sensitive `cmd_connect` unverified would be
  worse than the duplication. A Mac lane should do it, with the CLI tests.
- `grokaccounts/geminiaccounts.nextWorkDir` hands out an existing keyless `.<provider>-workN` folder as a free slot for a
  label-less add, and a lapsed account an agent still uses is exactly such a folder. The claim check here keeps the
  two routes from racing; whether nextWorkDir should skip a keyless folder that agents use is a separate change: kosmos#11412.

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
