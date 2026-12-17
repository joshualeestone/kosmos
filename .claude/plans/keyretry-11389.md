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

Consequences named so they are not surprises:
- For Gemini a key that appears or disappears between turns can move `GEMINI_CLI_HOME` (Kosmos's key home versus the
  account home), so a kept conversation id would name a session in the other home. The supervisor compares the CLI
  home (`GEMINI_CLI_HOME`, `GROK_HOME`) before and after each rebuild. A move is taken and drops the conversation id
  (said in the agent's log as `fresh-session`), so the turn starts a fresh session instead of relying on the CLI's
  resume failure being recognised as a lost session (no Gemini resume-failure text from another home has been
  measured). It moves when a key comes or goes, or when the person's own Gemini settings change what it chose.
- The one exception is reported, never guessed: `win32keyed.turnEnv` calls `onPinFailed` when a Gemini key home was
  needed and could not be made (an antivirus or indexer holding its settings). Then, if the key is the same and the last
  turn ran in a key home, that turn keeps the last env (said once per spell as `kept-env`), and the next good build is
  taken. A spell is capped at 3 kept turns (`KEPT_ENV_TURNS`): a key home that stays broken (its settings deleted and
  not writable) would otherwise hold the agent on it for good, so the 4th takes the new build, says `kept-env-ended`
  and starts a fresh conversation. An earlier version kept the last env whenever the home moved with the same key; that inferred a write failure
  from the env's shape and stuck an agent on a login home after the person chose a Google login in their own gemini.
- The hook file in the Grok home (for a default-account agent, the person's own ~/.grok) is checked every turn
  instead of every start, so if something else keeps changing it Kosmos puts its own back each turn. That is what the
  Mac supervisor already does before every launch (#7976); an unchanged file is not rewritten.
- The start still builds the env once (the board reporter and the first report use it before any turn); the first
  turn builds it again. The extra build is a few small reads.
- The Grok hook-file refusal line is logged once per home and reason per process (it would otherwise repeat each
  turn).

## Not in this slice (slice 2, same card)
A way to put a new key on an EXISTING key account (Settings and CLI). Today `POST /api/accounts/<p>/apikey` refuses an
existing account, while `kosmos accounts` tells the person to "add the key ... in Settings". Separate PR.

## Tests
`engine/win32codexsup.signedout-5948.test.js`:
- a retry after the key is back runs with the key and delivers the kept batch, clearing the board line;
- wired for real (no env, no stand-in for the account read): a temp Grok account whose key file appears after the
  first turn; the retry reads it;
- CONTROL: the same wiring with only the per-turn read switched off (a rebuild yielding nothing) stays signed out;
- a rebuild that throws keeps the last env;
- a key that appears, and one that goes away, move the CLI home and start a fresh conversation, logged once; the same
  home resumes (control in the same test);
- the person's own settings moving the home with the same key and no failure is taken (fresh once, then resumed);
- a reported key-home failure with the same key keeps the last env for those turns only, logged once, then the next
  good build is taken; with a different key it is not kept;
- wired for a Gemini agent: the production rebuild closure, with only `win32keyed.turnEnv` stood in
  (`o.keyedTurnEnv`), turns its `onPinFailed` into a kept key home (control: fails with the callback unwired);
- a rebuild that throws keeps the last env and logs `rekey-failed` once per spell.
`engine/win32keyed.test.js` also checks, with the real `turnEnv`: a Gemini key file that appears between two turns
(the person's settings choosing a login) moves `GEMINI_CLI_HOME` to the key home; `onPinFailed` is called when the key
home cannot be made and not when it was made or not needed.
`engine/win32keyed.test.js`: a hook file that cannot be written is logged once for three turns on one home, and
again for a second home; once set up, the same failure coming back is logged again.
Control run: with the `pump()` rebuild line removed, the first, wired and throw tests fail.
