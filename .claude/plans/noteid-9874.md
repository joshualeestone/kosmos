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
