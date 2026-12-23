# dlwatch-11750 (kosmos#11750): a download WebKit stops on without a word is treated as failed

## The defect
In the Mac app, a download whose Downloads folder cannot be written to sometimes did nothing at all: no file, no
message, no offer of another place. Measured 12-22 by the app's download selftest: 6 of 48 runs, always the second of
three refused saves. In every miss the app's log shows `decideDestinationUsing` handing WebKit the place ("saving a
download to Downloads as denied2.txt"), and then neither `downloadDidFinish` nor `didFailWithError` for the rest of the
run. Everything the person sees comes from those two, so nothing was said.

## Call (Splinter, 12-22 18:52: "build the watchdog; it is reversible, so it is your call")
- `watchForStall(download, dest:)`, armed right after each place is handed to WebKit (Downloads, and a place the person
  chose). After `downloadStallSeconds` (10 s), a download still in flight to that place, with
  `progress.completedUnitCount` at 0 and no file at the place, is failed through the delegate's own
  `didFailWithError`, then marked and cancelled. WebKit's own answer to the cancel is then ignored once.
- The failure has the shape WebKit gives when it cannot create the file (NSURLErrorCannotCreateFile, "Cannot create
  file"), with the folder's own access(2) reason under it when the folder cannot be written. So a refused Downloads
  offers another place, as a WebKit failure does; a folder that can be written gives the plain failure.
- Pure parts with mode-selftest rows: `downloadLooksStalled(bytes:fileThere:)`, `stalledDownloadError(folderErrno:)`.

## Rejected
- Finding WebKit's cause first: it is inside WebKit, the misses are 1 in 8, and the person needs a message either way.
- Cancelling without failing: the person would still see nothing.
- A longer wait: the selftest waits 15 s for each refusal to be said, and a person waiting on a click that did nothing
  reads 10 s as broken already.

## Weakest premise: is 10 s too short for a slow download?
The watch only fires when nothing at all has been written and there is no file at the place. WebKit calls
`decideDestinationUsing` after the answer's headers have arrived, so a slow server has already answered. What is left
is the first bytes of the body, plus the file WebKit makes at the place. A download that receives any byte, or whose
file exists, is never touched, however slow it is. The case it could misjudge: a server that sends headers, then holds
the body for over 10 s before its first byte (a folder zip that builds before it streams, over a slow Kosmos+ tunnel).
The board's folder zip streams as it builds, so its first bytes come at once. Not measured on a slow tunnel. **What
would change my mind:** a download seen failed by this watch while its server was still preparing the body; then the
watch should also require that the folder cannot be written.

## Checks
- `native-app.download-stall-11750.test.js` (new): both places handed to WebKit are watched; the watch acts only on a
  download still at that place with nothing written; it fails it through `didFailWithError`, then marks, then cancels;
  the stalled check is the first thing `didFailWithError` does. **Control:** against main's app source, 3 of its 4 fail
  (the instrument check passes).
- Mode selftest rows for the two pure functions, with controls (a byte written, a file there, a writable folder).
- All native-app source tests (308) pass, run from the repo folder (four of them open native-app/main.swift by a
  relative path).
- The download selftest, built from this branch, through the heavy slot: see the card.
