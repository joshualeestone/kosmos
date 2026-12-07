# noteid-9874: the room note names the room by its id (kosmos#9874 open item)

Stacked on residuals-9874 (which is on commalist-9872, on outsiderperson-9871). The PR opens after those merge.

## Change
- `unmatchedNote` takes the room's `projectId` as its eighth argument; its one caller passes it.
- The hold step in the note prints that id when it matches `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, else `<project-id>`.

## Tests
- `engine/messages.outsider-9871.test.js`: a plain id is printed; nine other values keep the placeholder.
- The two files whose OUTSIDE constant held `<project-id>` now expect their room's id (henderson-lease).
- Every test file that reads the note (9 files, 102 tests) passes. Mutants: the id never printed, and the guard removed; each fails the new test.

## Review
(rounds recorded below)

### Round 1 (sonnet, whole diff)
No BLOCKER or WARNING. NITs:
- An id starting with `_`, and one between 65 and 128 characters (idFor allows 128), fell back to the placeholder. FIXED: the regex is now `^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$`; a leading `-` still keeps the placeholder, because the command would read it as an option. Tested both ways.
- A differently-cased id could be printed. DEFERRED, not an issue: `projects.get` matches ids exactly, so such a post finds no room.

### Round 2 (opus, whole branch, no plan file)
No BLOCKER or WARNING.
- CONVENTION: the two CLI pass-through fixtures still held `<project-id>`, described as the engine's sentence. FIXED: they now hold `henderson-lease`.
- NIT: the comment credited the 128 limit to idFor (which caps at 64); it is chat.js's PROJECT_ID. FIXED.
- NIT: upper case is allowed though stored ids are lower case. DEFERRED: harmless, and it lets no shell character through.

### Round 3 (sonnet, whole branch, no plan file)
No BLOCKER or WARNING.
- NIT, raised for the second time: upper case is allowed, though no room id has it; the test used `Fleet_2`. FIXED: the check is now chat.js's PROJECT_ID shape, lower case only (with no leading -). The test prints `fleet_2` and refuses `Fleet`.
- NIT: the comment did not say where 128 comes from. FIXED: it names PROJECT_ID.

### Round 4 (opus, whole branch, no plan file)
No BLOCKER or WARNING.
- NIT: the comment read as if safeKey set the 128 limit. FIXED: holdStepId's comment says PROJECT_ID sets the limit and safeKey makes the character set.
- CONVENTION (outside the diff): server.js's not-an-agent refusal (#9871) built the same hold step with a check that allowed a leading -. FIXED: both sites now call one exported `messages.holdStepId`, so they cannot drift. Server test: a project named `-draft` gets the placeholder, with a control on a plain id from the same roster. A mutant putting back the old server check fails the test.
- NIT: the two CLI fixtures are stubs, so they cannot catch an engine change. Accepted: the engine tests carry that.

### Round 5 (sonnet, whole branch, no plan file): CONVERGED
No BLOCKER, WARNING or new actionable finding. NITs, each deferred as deliberate:
- The server refusal now prints the placeholder for an id with `.` or upper case. No real id has them (safeKey, idFor, PROJECT_ID), and the placeholder is the safe direction.
- holdStepId refuses a leading `-` that PROJECT_ID accepts. Deliberate and pinned by the server test.
- sendPost's own check is looser than holdStepId. Anything outside the stricter set prints the placeholder.
Every test file naming `kosmos task hold` (10 files, 247 tests) passes.

## Next
Pre-pr validation and the proof file come after #9877, #9872 and #9874 merge and this branch is rebased onto main; the PR opens then.
