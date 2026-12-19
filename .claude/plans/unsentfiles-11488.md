# kosmos#11488: a file stored for a message that is never sent leaves the store

## Cause

`engine/attachments.js` stores every upload as `<scope>/<owner>/<id>/` with a `record.json`. `sweepOrphans` removes only a folder with no record (an upload that never finished). A finished file has its record, so it stays whether or not a message ever named it. Three ways that happens: a file is added to the box and taken out before Send, `/giphy` Shuffle replaces a GIF already copied in, and a send is refused after its upload.

## The call

`sweepUnnamed()` in attachments.js. Once a day, starting ten minutes after the board starts, it does the following:
- It collects every id named as text in the places that keep a message's files (`NAME_HOLDERS`):
  - `chats/`, which holds direct chats, room member threads and rolled-over chat files;
  - `messages.jsonl` and the older `messages/` spill folder;
  - `task-chats/`;
  - `projects.json`, for done-when proof files;
  - `limitqueue/`, where a held message names its files by path.
- It adds each record's `marks` (a marked copy names its original).
- It **moves** each finished file that is unnamed and at least 7 days old, by both its record's `at` and its files' mtimes, to `attachments-unsent/<day moved>/<scope>/<owner>/<id>`.
- It deletes a dated folder there once it is 30 days old.

The sweep fails closed. If any holder cannot be read (anything but absent), nothing moves that run. A folder with no record is left to `sweepOrphans`. An unreadable date in a record keeps the file.

### Measured on a real board (this Mac's, read-only, 12-18)

875 records, 786 of them older than a day. **11 are named nowhere (17.9 MB).** All 11 are files the person put in an agent's direct-chat box, and each of those agents' chats exists, with hundreds of other files named. A wide scan reads every file in the store except attachments, agent homes, downloads and previews. It found exactly the same 11 as the scan of the holder list.

## Rejected

- **Parsing each holder's JSON for attachment fields.** Every holder has its own shape, and the limit queue names files only inside a path. A text scan for the id finds all of them, and a new field in an old holder is found with no change here.
- **Scanning the whole store every time.** It is 2.6 GB here (agent homes are 1.2 GB), read synchronously on the server. The holder scan reads about 17 MB, and on this board it agreed with the wide scan.
- **Deleting at once, as the card suggests.** A move costs nothing, and it makes a wrong call reversible for a month. A file named by a holder this sweep does not know about can be put back by hand.
- **One day of age, as the card suggests.** A file in a composer box is named nowhere on disk until Send. Seven days makes a slow send far less likely to lose its file, and the disk saved stays the same.
- **A route that deletes on removal from the box.** That covers each client separately and misses the refused send. One sweep on the board covers every client.

## Weakest premise

That `NAME_HOLDERS` lists every place that keeps a message's files. A later feature that stores an attachment id somewhere else, such as scheduled sends or drafts kept on the board, would have its files moved a week on. The mitigations:
- the move is reversible for 30 days;
- a comment in attachments.js says to add the place;
- the test pins the list, and checks each module's own folder or file name against it.

What would change my mind: a holder I missed. The read-only survey found these five. On this board the wide scan, which reads everything but four large folders, found nothing they miss.

## Tests (attachments.unsent-11488.test.js)

- An old, unnamed file is moved whole, and `read()` no longer finds it.
- A file named in each holder stays, while an unnamed control moves. The holders tested: direct chat, rolled-over chat, member thread, room log, spill folder, task chat, done-when proof, limit queue by path, and an id run beside other hex.
- A marked copy's original stays.
- Files kept: younger than a week by record or by mtime, no record, unreadable date.
- An unreadable holder means nothing moves. The control: once it is readable again, the file moves.
- The purge removes month-old day folders, keeps younger ones, and keeps any other name.
- `NAME_HOLDERS` matches the modules' own constants, and the server wiring is pinned.

Mutants, each failing the tests: drop marks, drop limitqueue, a non-overlapping id scan, failing open, no record-age check, no file-age check. One survives, and it is redundant: purging a folder that is not a date is also stopped by `Date.parse` returning NaN.
