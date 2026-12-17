# kosmos#11389 slice 1: a Windows key account recovers on the retry once its key is back

**Posture:** production

## Problem
Measured in the #5948 live check on Windows 0.8.64 (2026-12-17): a Grok agent on a key account, signed out because its
key file was gone, stayed signed out for 4 minutes and 3 retries after the key file came back. Only a restart cured it.
Cause: `engine/win32codexsup.js` builds the turn environment once, when the supervisor starts
(`win32keyed.turnEnv`, which reads the account's key file into `XAI_API_KEY` / `GEMINI_API_KEY`), and every turn,
the #5948 retry included, reuses it.

## Change (this slice)
- `engine/win32codexsup.js`: for Gemini and Grok (the `win32keyed` runners) keep the childEnv base and a `rekey`
  that calls `win32keyed.turnEnv(runner, base, configDir)`; `pump()` rebuilds `turnEnv` with it at the start of every
  turn. A rebuild that throws keeps the last env. `o.rekey` is the tests' stand-in (as `o.env`, `o.board` are).
- Codex, Antigravity and Muse are unchanged (their accounts are not a key file read into the env here).

## Design choice
Rebuild the whole keyed env each turn rather than patch only the key variable: for Gemini, whether a key is present
also decides the home pinning and NO_BROWSER (`win32keyed.turnEnv`), so a key-only patch would split that rule in two.
`turnEnv` copies its base and its writes are idempotent by content (the Grok hook file, the Gemini key-auth settings), so
a per-turn call costs a few small file reads. Rejected: rebuilding only on a retry (a key replaced while the agent is
working would still be ignored until a failure), and restarting the agent on a key change (no event tells the
supervisor the file changed, and a restart loses the in-memory conversation id).

## Not in this slice (slice 2, same card)
A way to put a new key on an EXISTING key account (Settings and CLI). Today `POST /api/accounts/<p>/apikey` refuses an
existing account, while `kosmos accounts` tells the person to "add the key ... in Settings". Separate PR.

## Tests
`engine/win32codexsup.signedout-5948.test.js`:
- a retry after the key is back runs with the key and delivers the kept batch, clearing the board line;
- CONTROL: without the per-turn read the retry keeps the stale env and stays signed out;
- wired for real (no env, no seam): a temp Grok account whose key file appears after the first turn; the retry reads it;
- a rebuild that throws keeps the last env.
Control run: with the `pump()` rebuild line removed, the first, wired and throw tests fail.
