# The computer that receives a company restore keeps its key (kosmos#11288, slice 2, the engine and the route)

**Finished looks like:** a company member's computer can make the key a restore is sent to, show its code, still have it after a restart days later, and open a release made to it. Nobody sees it yet: there is no screen, and the route is off.

**Why it is needed.** `restorerun.newDestination()` keeps the private half in memory. A restore waits 72 hours by default between the signatures and the release, so one restart of Kosmos would leave a release that opens nothing.

**Change.**
- `engine/restorekey.js`: make, read, show, use and remove one key. It is written before its code is given out, with mode 600 (on Windows, the access of its folder), and its public half is worked out again on every read. The file is created exclusively, so two processes at once end with one key and one code.
- `engine/restorerun.js`: `destinationOf(sk)`, the same object for a kept key. `newDestination()` now uses it.
- `/api/org/restorekey`: screen only, off unless `KOSMOS_ORG_RESTORE=1`. While the company cannot be read (a Leave or a join waiting for its answer, a damaged record) it neither shows nor removes the key. Once the computer is in no company, a key left from one can be removed.
- The file is on the list of secrets that get no last good copy, and on the list a backup skips. A backup already takes only named files of that folder; this is a second guard. The hand-over's key file joins the same list.

**Decided.**
- One key at a time per Kosmos. A second press shows the same code.
- The code is all 64 digits. An admin signs every digit, so a short one would promise a check nobody made.
- Any member's computer may make one, not only an admin's. The key opens nothing until a company admin registers it and two admins sign.

**Rejected:**
- This computer's existing device key: it signs, and this one has to decrypt.
- The member's own backup key: it would open that person's own backups too.

**Weakest premise:** that a file readable only by this login is good enough for the days of the wait. It is what the hand-over does today. The macOS Keychain would be stronger and would not cover Windows.

**Left for the next piece:** the screen, with pictures first.
