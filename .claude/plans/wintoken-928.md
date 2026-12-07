# wintoken-928: the token check on Windows

Card: private tracker 928 (claimed:pigeonpete). This PR says only "the token check on Windows".

## Decision
- `engine/boardauth.js` `tokenEnforced(env, platform)`: on win32 the board token is checked on every board, a fully
  sandboxed one included. Elsewhere it is `enforced(env)`, unchanged.
- The one way off on win32 is `AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS=1`, read only on a fully sandboxed board. It is
  set by every Windows test runner: tools/windows-tests.js, tools/windows-rest.js, windows.yml, windows-rootacl-8439.yml,
  and tools/run-tests.sh (where it is inert off Windows).
- `server.js`: `boardAuthState.on` comes from `tokenEnforced(LAUNCH_ENV_OVERRIDES, process.platform)`. The three start-up
  steps that belong to a real board (removal reapply, owner-only root, the Windows folder ACL) key on
  `realBoard = enforced(...)`, so a Windows throwaway that now checks the token does not also take a real board's steps.

- tools/windows-tests.js lets a value already set win, on purpose: `=0` runs the whole Windows suite with the token
  check on (loud 401/403s), the one way to find tests that rely on it. Only "1" turns it off. The CI workflows set
  "1" themselves, so an inherited value never reaches CI.

## Rejected
- Requiring HOME/USERPROFILE moved plus a Task Scheduler stub before turning the token off on Windows: a second
  set-therefore-safe test, keyed on variables that can point anywhere.
- Flipping `boardAuthState.on` alone: it also gated the three real-board start-up steps, which would then run on a
  throwaway's folders.

## Weakest premise
That every test which starts a sandboxed board on Windows inherits the runner's environment. 35 of the 76 Windows-run
files that start a board without a token spread process.env, and most of the rest run the board in-process; a file that
builds a fresh env for a spawned board would now meet a refusal on Windows. The PR's Windows CI run is what names them.

## Tests
`engine.boardauth.win32-928.test.js` (selected for Windows by its name):
- tokenEnforced on win32, darwin and linux, the sentence only on a fully sandboxed Windows board, only "1" counts.
- source pins: server.js uses tokenEnforced on its own platform; the real-board steps use realBoard.
- every Windows runner sets the sentence.
- Windows only: a fully sandboxed board started without the sentence refuses a tokenless compact and takes its own
  token (404 past the check); CONTROL: the same board with the sentence answers the tokenless call (404).
Mutant: `tokenEnforced` returning `enforced(env)` (today's rule) turns the first test red.
Updated pins: store.mode-hardening-1760 and win32rootacl-8439 now find `realBoard` where they found `boardAuthState.on`.

- Leaving a throwaway's data folder without the Windows folder ACL: the ACL step stays on real boards only. A
  throwaway's token is as private as the folder it was put in; that is the tester's choice of folder.

## Review rounds
#### Iteration 1: Round 1 (Sonnet, blind)
- [WARNING] A Windows test that builds a fresh env for a spawned board meets a refusal; a person running one file by hand on Windows, outside the runners, also lacks the sentence. Accepted as the stated premise: the PR's Windows CI names any offender, and by hand the fix is to set the sentence as the runners do.
- [WARNING] The source pin used a literal \n; a CRLF checkout on a person's Windows computer would fail it. Fixed: \s+.
- [NIT] Two comments still said a fixture never checks the token. Fixed in server.js and boardauth.js.
- [NIT] The boot test guessed a second token path the board never writes. Removed; the one path is store.ROOT.
- [NIT] x2: no finding (token written on a throwaway; the control arm discriminates).
#### Iteration 2: Round 2 (Opus, blind)
- [BLOCKER] server.asbrow-4405 and server.guide-on-connect-3660 start a board with a hand-built env, so the sentence never reached it: 403s on Windows. Fixed: both pass the sentence. New guard test: every Windows-selected file that starts a sandboxed board with a hand-built env must pass it (control: it fails with the sentence removed from asbrow).
- [WARNING] mobile-shots.js seals its board's env and its page sends no token, so on Windows its board would refuse every call. Fixed: it passes the sentence (its board is the tool's own throwaway).
- [WARNING] windows-tests.js set the sentence unconditionally. Fixed: a value already set wins, like the locale line.
- [NIT] boot(): a failed start leaked the board and the temp folder; no windowsHide. Fixed.
- [NIT] Two more comments still said a fixture never checks the token (boardauth.js header, server.js gate). Fixed.
- [NIT] A missing semicolon in the 1760 pin. Fixed.
- [NIT] The throwaway's folder ACL: recorded under Rejected.
- [NIT] The Windows arms rely on a readable roster for 404: a 409 there fails loudly in both arms, not falsely green. Accepted.
#### Iteration 3: Round 3 (Sonnet, blind, whole branch)
- No BLOCKER, no WARNING.
- [NIT] The guard's ">= 2" floor read as a scanner fault on a legitimate refactor. Fixed: it names the two files it must see.
- [NIT] The guard accepted any mention of the sentence. Fixed: it requires the key set to '1'. Its other blind spots (fork, exec, a server path held in a variable, a file-wide spread) are not hit today (measured by the reviewer) and are left as stated.
- [NIT] windows-tests.js lets an inherited value win: kept, now stated in the Decision section.
- Out of scope, stated: the render-* browser checks build their own env and run only on Mac and Linux (tools/browser-checks.sh); one run by hand on Windows would meet the token.

After review, pre-pr found two mechanical reds, both fixed: personlanguage's pin wants the locale line directly before
`const env = childEnv();` (the sentence line now sits above the locale comment), and the new test file now requires
test-support/tmpscope first (#9104). No behaviour changed.

### Final Ledger
| round | model | BLOCKER | WARNING | NIT | result |
|---|---|---|---|---|---|
| 1 | Sonnet | 0 | 2 | 4 | fixed or stated |
| 2 | Opus | 1 | 2 | 5 | fixed or stated |
| 3 | Sonnet, whole branch | 0 | 0 | 3 | converged |
