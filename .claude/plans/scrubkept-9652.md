# kosmos#9652: the feedback scrubber redacted the ordinary word "kept"

## Cause (measured 12-01 18:25)
- engine/feedbacksend.js installNames() redacts every profile key and displayName in the live profiles folder.
- The live folder on this Mac holds profiles/kept.json and loose.json, both written 2026-09-06, both with `dir` under the
  OS temp folder (`.../T/aw-discover-KW0BWS/work/kept`), which no longer exists: left by a run of engine/discover.test.js
  before it was sandboxed. No agent is named "kept".

## Call
- Skip a profile whose `dir` is inside a temp folder AND no longer exists (stat says ENOENT or ENOTDIR; any other error
  keeps the name). It is a test's leftover. Temp folders on a Mac or Linux: /tmp, /private/tmp, /var/folders,
  /private/var/folders (the roots sandboxed() uses), never os.tmpdir(). On Windows: os.tmpdir(), unless it is a drive
  root, the home folder or above it.
- Rejected (review rounds 1 and 3): os.tmpdir() on a Mac or Linux. It follows TMPDIR, which is often pointed at a
  folder that persists (create.js tempRoots() refuses it for that reason); TMPDIR=~/work would make every removed
  agent there a leftover and leak its name.
- Rejected: skip any profile whose folder is gone. A removed agent's name is still the person's own word and should
  stay redacted. Rejected: skip any temp-folder profile. A live test-board agent in a temp folder still has a real name.
- Rejected: deleting the two leftover files on this Mac. Not needed for the fix, and other installs may hold their own.
- Not touched: the key and path rules (the card says never loosen them).

## Weakest premise
That a person never keeps a real agent's folder inside a temp root (above; on Windows their TMP folder) and then deletes it. If they did, that
agent's name would no longer be redacted from feedback.

## Tests
engine/feedbacksend.test.js: the card's sentence keeps "kept" with a leftover profile; a real agent in the same
sentence is still redacted; controls for a live temp folder, a gone non-temp folder and no folder. Each guard has a mutant that turns a test red (leftoverRoots too, through its exported pure form).

## Review round 4 (sonnet)
- Fixed: the test's fixtures followed os.tmpdir(), which the fix ignores off Windows; they now sit under a literal /tmp with a precondition. Mutant (existence check deleted, odd TMPDIR) goes red.
- Declined: narrowing the skip to "key equals the folder's last name" or "never drop a displayName that differs from the key". Both narrow the weakest premise above, but a test's leftover need not match either shape, so they would trade a known false redaction for a guess. Would change my mind: a real report of an agent kept under /tmp and then wiped.

## Review round 5 (opus)
- Fixed: connect (registerOnly) accepts a temp folder, so the weakest premise was reachable. A profile with connectedAs is never a leftover; the real leftovers had none (measured on the two moved files).
- Fixed: tests for a stat error other than gone (EACCES, stubbed), a relative folder (run from inside the temp root so the arm can fail), and a connected agent. Each guard's mutant turns its own arm red (measured).
- Residual, accepted: an agent connected to a temp folder BEFORE 11-07 (no connectedAs yet) whose folder is later wiped loses its redaction. No sturdier field exists: the leftovers' fields are a subset of ordinary profiles'.
- Declined (nits 3, 4): a fixed Windows list and 8.3 short-name resolution. TEMP pointed at a lasting folder, or at home in short form, is rare, and the connectedAs guard now covers connected agents there too. Would change my mind: a Windows report of a removed agent's name leaking.

## Review round 6 (sonnet)
- Fixed: testLeftover stat'ed every profile's folder before the path test, so a real agent on a hung share could stall a send. The path test now runs first; only a temp-root folder is ever stat'ed. New arm asserts a folder outside the roots is never stat'ed; the old order turns it red (measured).
- Accepted (nit 2): the root test is case-sensitive on a Mac, so /TMP/x is not a leftover. That fails safe (the name stays redacted).

## Review round 7 (opus)
- Fixed: leftoverRoots read os.homedir() as a default parameter on every platform; if it throws (and the store needs no home folder because AGENT_WORKFORCE_HOME is set), the throw ended installNames' profile loop and every agent's name leaked. testLeftover now catches any throw and keeps the name; the home and temp folders are read only on Windows. New arm pins AGENT_WORKFORCE_HOME (same folder, precondition asserted), stubs both to throw: the round-6 code leaks there (measured), this code does not.
- Not separately tested: the lazy read. With the catch in place, eager defaults stay green; the catch is the guard, the lazy read only avoids a pointless call.
- Fixed (nit 2): sandboxed() now maps over LEFTOVER_ROOTS, so the two lists cannot drift.
- Measured along the way: on main, a throwing os.homedir() with no AGENT_WORKFORCE_HOME already blanks every profile name, through store.PROFILES. That is the store's, not this card's, and Kosmos cannot read its own data in that state either.
