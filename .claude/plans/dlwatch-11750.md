# dlwatch-11750 (kosmos#11750): a download WebKit stops on without a word is treated as failed

## The defect
In the Mac app, a download whose Downloads folder cannot be written to sometimes did nothing at all: no file, no
message, no offer of another place. Measured 12-22 by the app's download selftest: 6 of 48 runs, always the second of
three refused saves. In every miss the app's log shows `decideDestinationUsing` handing WebKit the place ("saving a
download to Downloads as denied2.txt"), and then neither `downloadDidFinish` nor `didFailWithError` for the rest of the
run. Everything the person sees comes from those two, so nothing was said.

## Call (Splinter, 12-22 18:52: "build the watchdog; it is reversible, so it is your call")
- `watchForStall(download, dest:)`, armed right after Downloads is handed to WebKit. A place the person picked in the
  Save panel is not watched (review 3): macOS lets the app write the one file they chose, which a new file beside it
  would not share, so the folder check could call it refused while WebKit can write it. Every stall seen was in
  Downloads. After `downloadStallSeconds` (10 s), a download still in flight to that place, with
  `progress.completedUnitCount` at 0, no file at the place, AND a folder the app cannot create a file in, is failed
  through the delegate's own `didFailWithError`, then marked and cancelled. If WebKit answers the cancel, that answer
  is ignored once.
- The folder is tried by creating (then removing) a uniquely named file there, not by access(2): macOS privacy refuses
  at open, and access(2) does not ask it (review 1). The errno from that open goes under the failure, in the shape
  WebKit gives when it cannot create the file, so a refused Downloads offers another place and EPERM can lead to the
  restart offer (#9093), as a WebKit failure does. Only EPERM, EACCES, EROFS, ENOSPC and EDQUOT count as the folder
  not taking a file (review 6); any other errno from the check (EMFILE, EINTR, EIO) leaves the download alone.
- The folder check runs off the main queue (review 2): while macOS asks the person about the folder, the open can wait
  for their answer, and on the main queue the window would hang meanwhile. Back on the main queue, the download is
  read again (still at that place, still nothing written) before it is failed. A check file that cannot be removed is
  said in the log, by its name only. The check holds the download weakly.
- A stalled download that finishes after all (only if the folder check was wrong) is put back in flight, so it is
  marked as downloaded and bounced (review 5). The person was already told it failed; that stands, and it is not listed
  as saved.
- Pure parts with mode-selftest rows: `downloadLooksStalled(bytes:fileThere:folderRefusal:)`,
  `stalledDownloadError(folderErrno:)`.

## Rejected
- Finding WebKit's cause first: it is inside WebKit, the misses are 1 in 8, and the person needs a message either way.
- Cancelling without failing: the person would still see nothing.
- A longer wait: the selftest waits 15 s for each refusal to be said, and a person waiting on a click that did nothing
  reads 10 s as broken already.
- Acting on a stall in a folder that can be written (review 1): a server slow to send its first byte would be failed
  with a reason that is not true. A stall there stays silent, as before; none has been seen.
- Looking again after the first byte: a download that writes and then stops is not this card, and is not covered.
- A download WebKit lets go without a word (none seen): not covered. Clearing its entry by address (review 3) was
  taken out (review 4), because a later download can be given the same address and place, and its entry would be
  cleared instead.
- Side effect, accepted: a stalled-looking download in a writable Downloads makes the app create and remove one hidden
  file there, which a sync client or folder action can notice.

## Weakest premise
That a refused folder is what every real stall has in common. The measured stalls (6 of 48 selftest runs) were all in
a folder refused with chmod (EACCES). That the open refuses the same way under a macOS privacy refusal (EPERM) is
reasoned, not measured: privacy is checked when a file is opened, so the open should see it, but there is no privacy
refusal on this computer to try it against. If the person has not yet answered macOS's question about Downloads, the
open may be what asks it. A second premise, also untested: that WebKit keeps a stalled download alive. The app holds it
only weakly, so if a stall is WebKit dropping the object, the watch finds nothing and says nothing (listed under
Rejected as not covered). **What would change my mind:** a stall seen in a folder the app can write to; then the watch
would need another sign than the folder.

## Checks
- `native-app.download-stall-11750.test.js` (new): the Downloads place is watched and a picked place is not; the watch acts only on a
  download still at that place with nothing written; it fails it through `didFailWithError`, then marks, then cancels;
  the stalled check is the first thing `didFailWithError` does. **Control:** against main's app source, every test but the
  instrument check fails.
- Mode selftest rows for the two pure functions, with controls (a byte written, a file there, a writable folder), and
  an EPERM row for the restart route.
- All native-app source tests (308) pass, run from the repo folder (four of them open native-app/main.swift by a
  relative path).
- The download selftest, built from this branch, through the heavy slot: see the card.
