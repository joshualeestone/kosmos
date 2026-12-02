# kosmos#9652: the feedback scrubber redacted the ordinary word "kept"

## Cause (measured 12-01 18:25)
- engine/feedbacksend.js installNames() redacts every profile key and displayName in the live profiles folder.
- The live folder on this Mac holds profiles/kept.json and loose.json, both written 2026-09-06, both with `dir` under the
  OS temp folder (`.../T/aw-discover-KW0BWS/work/kept`), which no longer exists: left by a run of engine/discover.test.js
  before it was sandboxed. No agent is named "kept".

## Call
- Skip a profile whose `dir` is inside a temp folder AND no longer exists (stat says ENOENT or ENOTDIR; any other error
  keeps the name). It is a test's leftover. Temp folders: /tmp, /private/tmp, /var/folders, /private/var/folders (the
  roots sandboxed() uses), plus os.tmpdir() only when it is not a drive root and not the home folder or above it.
- Rejected (review round 1): os.tmpdir() alone. It follows TMPDIR, and TMPDIR=/ would make every gone folder a
  leftover, leaking a removed agent's name. Same reason sandboxed() refuses it.
- Rejected: skip any profile whose folder is gone. A removed agent's name is still the person's own word and should
  stay redacted. Rejected: skip any temp-folder profile. A live test-board agent in a temp folder still has a real name.
- Rejected: deleting the two leftover files on this Mac. Not needed for the fix, and other installs may hold their own.
- Not touched: the key and path rules (the card says never loosen them).

## Weakest premise
That a person never keeps a real agent's folder inside the OS temp folder and then deletes it. If they did, that
agent's name would no longer be redacted from feedback.

## Tests
engine/feedbacksend.test.js: the card's sentence keeps "kept" with a leftover profile; a real agent in the same
sentence is still redacted; controls for a live temp folder, a gone non-temp folder and no folder. Four mutants, each red.
