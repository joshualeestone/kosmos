# logwall-10260: the keychain wall also refuses the system's log store and power log

Card: kosmos#10260. STACKED on keychainwall-10228 (PR #10236): this branch starts from that PR's head and opens as
its own PR once #10236 is on main (rebase onto main then; only engine/keychainwall.js and its test are touched).

## What was open

Behind the slice 1 profile a provider tool is refused the Keychains folder, and `log show` refuses to run in a
sandbox, but the files `log show` reads are plain files an admin user's programs can open: the diagnostics folder
and the power log folder under /private/var/db. They hold what every process on the computer logged.

## The change

One more rule in the profile: no read and no write under `/private/var/db/diagnostics` and
`/private/var/db/powerlog`. Literal paths (the system's own, the same on every Mac).

## The call

- Add the rule now. Rejected: waiting for a signed-in Grok turn behind it first (it needs a real account behind
  the wall; the per-agent switch is where that is found out, and taking an agent off the wall is one line).
- Rejected: refusing `/private/var/db/uuidtext` too. It holds the format strings from programs' own binaries, not
  what was logged.
- Weakest premise: that "the same output for a turn the API refuses" covers a full signed-in session with tools and
  subprocesses. A crash reporter or a runtime that reads its own logs would show only there.
- What would change my mind: a walled agent's start or turn failing with a path under those folders in its error.

## Measured (2026-12-06, on the fleet Mac)

Each tool behind the slice 1 profile, then behind the same plus the refusal (and uuidtext, which is wider than what
ships), in a throwaway home with a made-up key:
- Codex 0.149.1: start, and one turn as far as the API's 401: the same output, ids and times aside.
- Gemini CLI 0.72.0: start, and one turn as far as the API's 400: the same.
- Grok 1.0.100 and agy 1.5.25: start the same.
- Controls: `cat` of a file in the diagnostics folder and `ls` of the folder, behind the rule: refused.

## NOT measured

- A signed-in Grok turn (with a made-up key it says "Not signed in" before any turn).
- Which of these files any tool opens. The plan was to read the refusals from the system log; this system's log
  holds no line for a sandbox refusal (the control was refused and left none), and the reporting forms of a rule are
  not accepted. Watching opens another way needs root.
- A user who is not an admin: the diagnostics folder is closed to them already; the rule changes nothing there.
- Whether anything in those files today is a secret. Nothing here reads their contents (the test takes one byte and
  does not show it).

## Test

`supervisor.keychainwall-10228.test.js`, one new arm: a real file in the folders gives its one byte in a sandbox
that refuses nothing (control) and none behind the wall; the folder does not list; the folder above it still does.
Skipped, saying why, where no such file opens outside the wall. Mutations (each refused unless the rule is found
once): writes only, the rule gone, allow in place of deny: all red.
