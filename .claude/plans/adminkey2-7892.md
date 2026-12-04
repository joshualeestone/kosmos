# kosmos#7892 slice 2: set an admin key that cannot be used here aside

Stacked on slice 1 (PR #9931, head 66a7727eed). Rebase onto main once Baron's pool merges #9931.

## What slice 1 left (card comment 7426070518) and what this slice does with each
1. **Setting a key aside** (another company's, a damaged record, a missing file): BUILT. `adminkey.setAside()` moves the
   record and the whole key folder into `admin-key-set-aside/<iso time>-<8 hex>/`. Rename only; never deletes, since a
   Secure Enclave key file cannot be made again. Refused while a key is being made. The route offers and accepts it only
   for the three stuck states, re-read at the press. The page shows "Set this key aside" only when the read says `aside`.
2. **A key file left when its record could not be saved**: BUILT. make() sets that one file aside at once.
3. **A local process that is not an agent can pass isViaScreen**: NOT HERE. It is the board-wide screen gate every
   Settings route uses; changing it for one route would make this route disagree with the rest. Its own card if wanted.
4. **The read() comment on Windows**: no change needed; the comment already says O_NOFOLLOW is undefined on win32 and
   read() asks lstat first there.
5. **POST status codes**: BUILT. A refused make is 409 (already, other company, busy, sign-in, unreadable, bad ids, no
   helper); a failure is 500. The body is unchanged, and the page reads `because` whatever the status.

## Decisions
- Moved, not deleted. Rejected deleting: irreversible, and the record of another company's key may be needed by support.
- No confirm step on the button: the action is reversible (the files are moved, not removed).
  Review 7: another company's key may still work for that company, so its sentence now says setting it aside takes
  it out of use here and keeps it. Rejected a confirm step: the sentence beside the button already says what it does.
- A working key for this company is never offered for setting aside. Rejected offering it: "make a new key" while one
  works is a different action (a key rotation) with roster consequences; not asked for.

## Weakest premise
That a rename inside the data root is always on one filesystem. It is (both paths are under the same root), so
renameSync cannot fall back to a copy.

## Tests
engine/adminkey-7892.test.js (20), server.adminkey-7892.test.js (12), web.adminkey-7892.test.js (14). Mutants: no
failed-save cleanup, aside always offered, record not moved, no busy guard: each turns the suite red.
