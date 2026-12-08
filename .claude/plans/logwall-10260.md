# logwall-10260: the keychain wall also refuses the system's log store and power log

Card: kosmos#10260. Was stacked on keychainwall-10228 (PR #10236); #10236 merged 12-08, and this branch was rebased
onto main then (one commit; only engine/keychainwall.js and its test are touched).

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
- A user who is not an admin: the diagnostics folder is closed to them already, but the power log is world-readable,
  so for that user the rule is the only thing that closes it (corrected in review 3).
- Whether anything in those files today is a secret. Nothing here reads their contents (the test takes one byte and
  does not show it).

## Test

`supervisor.keychainwall-10228.test.js`, one new arm: a real file in the folders gives its one byte in a sandbox
that refuses nothing (control) and none behind the wall; the folder does not list; the folder above it still does.
Skipped, saying why, where no such file opens outside the wall. Mutations (each refused unless the rule is found
once): writes only, the rule gone, allow in place of deny: all red.

## Review 1 (Opus, 12-08): no BLOCKER or MAJOR; 4 MINOR, 3 NIT
- MINOR, fixed: the comments said the log was closed; the rule refuses the stored FILES only. The live stream is a
  system service the profile allows, and `log stream`/`log show` stop behind a sandbox by their own check (exit 64).
  Both the module header and the rule's comment now say so; a program asking that service directly is NOT measured.
- MINOR, fixed: the powerlog half was never tested by behaviour (its files sit under Library/, and the arm looked
  only at the top of each folder). Now each folder the rule names must exist, and each is checked by behaviour with a
  file found a few folders deep; a folder with no openable file is said in the output. Both folders are checked on
  this Mac. Mutations, each red: powerlog taken out of the rule only; powerlog misspelled the same way in the rule
  and the list (caught by the new folder-exists line, which the string check alone missed).
- MINOR, fixed: the other-processes'-environment comment had been pushed above the log arm by the rebase; it is back
  above its own test.
- MINOR, recorded: CI may skip the arm everywhere. The diagnostics folder is root:admin 0750, so only an admin
  account opens it; whether any CI runner account is an admin is NOT measured. The arm says why it skips.
- NIT, fixed: "a file beside the store still opens" now says what the code checks (the folder above still lists).
- NIT, accepted: a file rotated between the control and the walled read gives a red with "No such file"; it
  cannot read green.
- NIT, fixed: the stale "stacked" line above.

## Review 2 (Sonnet, 12-08): no BLOCKER; 1 MAJOR, 3 MINOR, 3 NIT
- MAJOR, fixed: the arm passed with a folder unchecked when only the other folder had an openable file (a log line
  said so, nothing asserted it). Now one test per folder: a folder with no openable file outside the wall is a
  SKIPPED test naming that folder, never a pass. Plus one test, skipped only where sandbox-exec is unusable, that pins
  the two folders, that the profile names each, that each exists, and that /private/var/db still lists behind the
  wall. Mutation: the powerlog rule narrowed to a path under it; both the pin and the powerlog behaviour test red.
  18 of 18 pass on this Mac, both folders checked by behaviour.
- MINOR, fixed in words: writes are refused by the rule but not tested: outside the wall the folders' own
  permissions refuse a write too, so no control could show the wall doing it. The comments say so.
- MINOR, fixed: the listing check matches "Operation not permitted" too.
- MINOR, fixed: the file search looks at no more than 5000 entries and runs once per folder.
- NITs fixed: the long comment line rewrapped; the header says a folder's test skips, not the arm. Accepted: "both
  folders checked" is this Mac's measurement; CI's account is not measured (review 1).

## Review 3 (Opus, 12-08): ready; no BLOCKER or MAJOR; 3 MINOR, 4 NIT, all fixed
It re-measured the refusal under /private/var, /var and the data-volume path (0 bytes walled, 1 byte in the control).
- MINOR: the power log is world-readable (root:wheel 755, files 644), not admin-only like the log store. The rule
  comment, the test header and the NOT measured line said otherwise; all three now say the power log is open to
  every user, so for a non-admin user this rule is the only thing closing it.
- MINOR: the pin skipped wherever the sandbox was unusable, though its string checks need none. Now one test runs on
  every runner (the two folders, and the profile's exact deny line); the folder-exists and listing checks stay
  Mac-only. Mutation: the list narrowed to powerlog/Library; the every-runner test red.
- MINOR: a folder missing on a Mac is a red in the pin, on purpose (that is the misspelling guard); the header said
  it skipped, and now says it is a red.
- NITs: the deny rule is built from LOG_FOLDERS (one copy; the profile text is byte-identical); the power log is
  described as power and app-usage records; sandboxUsable() is worked out once for the log tests; two stale
  comments reworded (the profile's "everything allowed except the one folder", and where the folder was listed).
19 of 19 pass on this Mac.

## Review 4 (Sonnet, 12-08): ready; no BLOCKER or MAJOR; 4 MINOR, 2 NIT (the NITs: the listing check's wording, and
per-test temp folders; both accepted with the last item below)
Checked the round 3 fixes: LOG_FOLDERS defined before PROFILE, the built rule identical to the pin's string, no
other caller of the module, the folder modes as the comments say.
- MINOR, fixed in words: the header said a missing folder is a red; it is, but only where the folder-exists test
  runs (a Mac with a working sandbox-exec). The header now says so.
- Accepted: the parent-listing check catches only a wall wider than /private/var/db's children, not every
  over-broad rule; a non-admin CI account skips the diagnostics test (said by its skip; review 1); the file search
  runs at load even under a name filter (bounded by 5000 entries and depth 4); temp folders follow the file's
  existing pattern.

## Review 5 (Opus, 12-08): ready; no defect
Checked the round 4 comment against the code: a missing folder is a red only in the folder-exists test, which runs only
on a Mac where sandbox-exec works; elsewhere only the every-runner pin runs (on a Mac already inside a sandbox, a name
misspelled in both places goes unseen there, which is inherent). Converged.
