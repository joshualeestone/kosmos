# grokrest-win-10222: a Windows Grok turn sets the same Grok settings as the Mac launch (kosmos#10222, Windows half of #10221)

**Posture:** production

## Why

#10221 (on main) made the Mac Grok launch set all eighteen compatibility cells (win32keyed.js GROK_COMPAT_OFF's ten
plus engine/grokcompat.js GROK_COMPAT_OFF_REST's eight) and GROK_SUBAGENTS=0 (GROK_AGENT_OFF). The Windows turn env
(engine/win32keyed.js turnEnv) still set only the ten, so a Windows Grok agent left the Codex cells, the two SESSIONS
cells and subagents on, and two comments said things that were no longer true.

## Change

1. `turnEnv`, Grok branch: one loop over `{ ...GROK_COMPAT_OFF, ...GROK_COMPAT_OFF_REST, ...GROK_AGENT_OFF }`, the last
   two required from engine/grokcompat.js: the same objects the Mac launch is pinned to, never a copy.
2. win32keyed.js comment (the "sets the same list" line) now says what both platforms set and which tests pin them; the
   [compat.codex] note says the 1.0.100 binary names those cells and that they are now set off.
3. grokcompat.js header: no longer says the Windows turn env sets only the ten.
4. engine.reachable.test.js: GROK_COMPAT_OFF_REST and GROK_AGENT_OFF come off TRIAGED_5548 (they now have a production
   caller; the test itself asked for this).
5. New engine/win32keyed.grokrest-10222.test.js: the lists are the 18 cells plus GROK_SUBAGENTS=0, none twice; a Grok
   turn (key account, subscription, default account) sets EXACTLY those GROK_* settings, overriding inherited ones; a
   Gemini turn sets none (control).

## Checks

- New test 3/3; against main's win32keyed.js the turn-env test fails (measured; the other two are about the lists).
- win32keyed 27/27, win32keyed.signedout-5948 26/26, create.test 136 pass / 116 skipped (POSIX arms); policy tests
  green (fixture-discipline, no-name-refs-3071, engine.reachable after the TRIAGED change, windows-tests-1777,
  win32-separator-guard, windows-coupling-audit-1732, tmpscope-first-9104); once with an 8.3 TEMP.

## Not in this change (review round 1)

- Claude plugins are not a setting: no environment variable stops them. The Windows step for them is kosmos#9933
  (pull request #10359), not on main as this is written; until it lands a Windows Grok agent still gets the person's
  Claude plugins. The comments now say the parity here is the SETTINGS only and point at #10359.

## Not measured

- A real grok.exe on Windows reading these variables: needs an xAI sign-in on the box (parked on Josh, as #9933's live
  checks). The Mac measured them on grok 1.0.41, 1.0.77 and 1.0.100.
