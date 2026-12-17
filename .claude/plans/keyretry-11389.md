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
  home (`GEMINI_CLI_HOME`, `GROK_HOME`) before and after each rebuild. A move WITH a key change drops the conversation
  id (said in the agent's log as `fresh-session`), so the turn starts a fresh session instead of relying on the CLI's
  resume failure being recognised as a lost session (no Gemini resume-failure text from another home has been
  measured); the key change is the reason, and it is the change the person made. A move with the SAME key is a key
  home that could not be written this turn (`pinKeyAuth` fails, an antivirus or indexer holding its settings): the last
  env is kept, so a passing write failure costs neither the conversation nor a turn on a home that chose a login.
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
- a key change that moves the CLI home starts a fresh conversation and logs `fresh-session` once, while the same home
  resumes it (control in the same test);
- a home that moves with the same key keeps the last env and resumes the conversation.
`engine/win32keyed.test.js` also checks the premise with the real `turnEnv`: a Gemini key file that appears between
two turns (the person's settings choosing a login) moves `GEMINI_CLI_HOME` to the key home.
`engine/win32keyed.test.js`: a hook file that cannot be written is logged once for three turns on one home, and
again for a second home; once set up, the same failure coming back is logged again.
Control run: with the `pump()` rebuild line removed, the first, wired and throw tests fail.
