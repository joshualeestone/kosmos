# #9659: `kosmos task wake --file` on a file that does not exist yet

Follow-up to #8669 (Splinter checked it live on main 8a9f76c7b9, 12-01). A file wake on a path that did not exist was
refused with the sentence for a forbidden place, even in an ordinary folder.

## Change (engine/taskwake.js only)
- `waitingFor(p)`: when NOTHING is at the path (lstat ENOENT, so not even a dangling link), the nearest existing folder
  up the path is judged by its own real path with #8669's rules (inside the home folder, no dot folder, not Library);
  the home folder itself may hold the file. The missing names after it may not start with a dot, nor be Library right
  under home. Its own folder there and allowed: `{ waiting }`. A folder on the way missing but the nearest existing
  one allowed: `{ noFolder: <first missing name> }`. Every other case: today's one sentence.
- `prepare`: a waiting file is stored as `{ kind: 'file', path, name, from: 'missing' }`; a missing folder is said
  plainly ("there is no folder named X there yet: make it, then set the wake again"); the rest keeps the refusal.
- `wakeProblem` accepts `from: 'missing'`; `describe` says "<name> to be made" (task show, list marks).
- `probe` for `from: 'missing'`: nothing there yet is `{ met: false }` (never "removed", so it does not spend the
  wake); something there is judged NOW by its real path, as any watched file is: a link made there into a hidden folder
  or Library is refused ("Kosmos cannot watch that file any more"); an ordinary file fires "it was made".
- The CLIs (Mac and Windows) only make the path a full one (the Mac CLI as `$PWD/<what was typed>`, untidied);
  neither checks the file exists, so no CLI change.

## Rejected
- Saying "that file does not exist" for every missing path: it would tell whether a path exists in a place the board
  may not look. The plain missing-folder words are given only when the nearest existing folder is allowed.

## Weakest premise
That judging the nearest existing folder now and the file's real path when it appears is enough. Between the two, the
folder itself could be replaced by a link into a forbidden place; the judgement at appearance reads the file's real
path, links followed, so that is refused then. Not covered: a wake that fires "it was made" and is then re-armed is
an existing #8669 behaviour, unchanged here.

## Tests
- engine/taskwake-notyet-9659.test.js (4): case 1 (accepted, waits, fires when made; in home itself too; control: an
  existing file keeps a fingerprint), case 2 (a missing folder said plainly; hidden, Library, a hidden name and outside
  home keep the one refusal), case 3 (a folder reached by a link to a hidden folder is refused), and a link to a hidden
  file made at the path later is refused when it appears (control: an ordinary file made there fires).
- engine/taskwake-8669.test.js: its missing-file assertion now expects the wake (the card's change).
- Mutants, each caught by its own test: no real-path judgement at appearance; no hidden-name check on missing folders;
  no real-path check on the existing folder.
- taskwake-8669, web.task-wake-8669, cli.task-listmarks-render-9203, cli.task-wake-8669, cli.task-show-8202,
  cli.task-8734: green.

## Review 1 (no blocker; two warnings fixed)
- A `..` through a hidden folder or Library answered differently by whether that folder existed (#8669 had the same
  through an existing file): `wakeProblem` now takes only a full path for this computer in its plain form (no `.` or
  `..` part, no trailing separator, a drive letter only on Windows). The CLIs already send that form. Also fixes a
  trailing slash (a wake that could never fire) and a drive path read relative to the board's folder on a Mac.
- A link on the way (to nothing, or a folder swapped for a link after the wake was set) answered differently by
  whether its target existed: a link to nothing on the way is the one refusal; at the check, a path that no longer
  qualifies answers "Kosmos cannot watch that file" whether or not anything is behind it.
- Tests (7 in the new file): the `..` and trailing-slash forms, a link to nothing on the way, a forbidden folder with
  several missing names (and through a link), and a folder swapped for a link after the wake (same answer with the
  file there or not). Mutants for each of the three fixes are caught.
- Not changed: a hard link made at the path is not a link to the board (it only runs stat; nothing is read). A file wake
  fires once, as #8669's do (the card's "again on later changes" describes the existing file wake, not a re-arm).

## Review 2 (no blocker; two warnings fixed)
- My review-1 claim "the CLIs already send that form" was wrong: the Mac CLI sends `$PWD/./notes.md` for ./notes.md,
  which the strict check refused, and wakes stored under #8669 in that form would have been skipped by pending/owed.
  Now `prepare` tidies the path by its TEXT (path.resolve) before any disk read and stores the tidied path; a path
  not absolute for this computer is refused (a drive letter off Windows); `wakeProblem` keeps #8669's shape rule, so
  stored wakes stay readable. A `..` through a hidden folder is resolved as text and never looked at: the same answer
  whether that folder exists or not (tested).
- A waiting file's folder removed (in an allowed place): "the folder is not there just now", still waiting. A refused
  read: the read-permission sentence. At appearance the real path is lstat'ed, so a link swapped in reads as not a file.
- Symlink tests skip on Windows (rights). Mutants for the tidy, the absolute check and the missing-folder words are
  each caught.

## Review 3 (no blocker; one warning fixed)
- Tidying `..` by text changed WHICH file is watched after a link (`cd` into a link, then `../notes.md`: main watched
  the link's real parent's file; the branch watched a missing one). Now only `.` parts, repeated separators and a
  trailing separator are tidied by text; a `..` stays, is decided by the real path for an existing file (as on main),
  and a file not made yet is never accepted through one (the one refusal, so no `..` can tell whether a hidden folder
  exists). Test: a link then `..` to an existing file is watched (fingerprint), with the main behaviour.
- A refused read while a waiting wake is checked now answers like any other no. On Windows a missing name like an 8.3
  short name (`SSH~1`) is the one refusal (it can stand for a hidden folder).
- Decided, not changed: the moment between judging the appearing file's real path and its lstat is the same gap
  #8669's stat has (nothing is read); a task copy without local paths drops `from`, but every view today computes the
  words before the paths are dropped. Windows has no AppData rule (main; outside this card).

## Review 4 (no blocker; one warning fixed)
- Review 3's comment overclaimed: for an EXISTING file, `~/.ssh/../todo.md` was accepted with `.ssh` present and
  refused with it absent (main's behaviour, reopened by review 3). Now, before any disk read, the text before each `..`
  that is inside the home folder (as typed, or by its real path) and passes through a dot folder or Library gives the
  one refusal, for a file made or not. Review 3's link case (`~/work3/lnk/../notes.md`) still works. Test: an existing
  file through `.dot/..` with the folder present and absent, the same sentence, and a control through a plain folder.
- On a Mac only `/` separates (a backslash is part of a name); a path with two leading separators (a share) is refused
  before any read.
- Decided, not changed (main's behaviour, outside this card): the System Settings sentence for a protected folder can
  show it exists; the disk is read before the home check for paths outside home (autofs, shares other than `//`); on
  Windows a `/`-rooted path without a drive letter is read against the board's drive.

## Review 5 (no blocker; one warning fixed)
- Review 4's TEXT check was bypassed three ways (measured): home spelled in another letter case, a link from outside
  home into home, and a link inside home into Library (the iCloud shape). Each `..` is now judged by the REAL path of
  what comes before it: that folder must exist and be the home folder or pass fileAllowed; missing, forbidden, a link
  to nothing or a refused read are all the one refusal. Tests: each bypass with the folder present and absent (the
  same sentence), and Library present and absent in a second home. The review 4 version fails the new test.
- Noted: a board downgraded to a version before this change would read a stored `from: 'missing'` as a fingerprint
  and, after two looks with no file, say "it was removed". Only on a downgrade.

## Review 6 (no blocker; one warning fixed)
- The card's own bug survived for `cd sub; ../todo.md` (the Mac CLI sends `$PWD/../todo.md`): any `..` to a file not
  made yet was refused. Since review 5 makes every folder before a `..` exist and be allowed by its real path,
  `<folder>/..` is now replaced by that folder's REAL parent and the path rebuilt without `..`; it reveals nothing the
  check has not answered, keeps review 3's link meaning, and is what is stored. Test: `proj7/sub/../todo7.md` not made
  yet is accepted and stored as `<home real>/proj7/todo7.md`; a missing `nosub` before the `..` is the one refusal.
  The no-rebuild mutant fails it.
- The forbidden-place sentence is one constant (CANNOT_WATCH); the length check runs before the `..` loop; the
  letter-case arm reports when a case-sensitive disk skips it; a link at the path (even to nothing) is deliberately the
  one refusal (commented).

## Review 7: no blocker, no warning (converged); nits fixed
- A link kept in a hidden folder pointing somewhere allowed (`~/.cfg/lnk/new.md`) was accepted for a file not made yet,
  telling it apart from a missing one: waitingFor now also refuses a path whose text under home passes through a dot
  folder or Library. A `..` after a FILE is refused (it must be a folder). The real path in hand is judged once, and
  the rebuild uses path.join (a Windows drive root no longer doubles its separator). A stale comment and test title.
- Decided: no route-level test pins "to be made" through the server or CLI; every view computes the words before local
  paths are removed (review 3), and describe() is tested at engine level.
