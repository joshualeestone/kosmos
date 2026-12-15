# builtfile-11199: small command fixes from feedback (kosmos#11199)

Base: origin/main 13279937ae. No page change, so no pictures.

## 1. `task built --file /c/...` on Windows
Cause: the Git Bash command script (tools/windows/kosmos.sh) turns path conversion off for every argument and converts only
a named flag of a few verbs. `task built` was not one, so `/c/x` and `/tmp/x` reached Windows as they were.
- The script converts `--file` for `post` and `task built|check|review|ran|wake` too, as it did for `reply`.
- The Windows command reads `/c/x` as `C:/x` itself (`gitBashPath`), for paths that arrive another way and for verbs that
  take a bare path (`fingerprint`, `project who`); the script converts those verbs' paths too. A file really at the literal place wins. Off Windows nothing changes.
- A `..` in a reply's or post's path is still refused for the `..`.

## 2. A mark without `--file` keeps the files
It used to withdraw the marker's own file (review 5 of #6330: keeping it presented the old one as current). Two things
changed since: `kosmos task files` says when a delivered file has changed (#8214), and the answer to the mark can say it.
- Every mark without files keeps them. The sender's own is no check of its own file; nor is one from a caller with no name.
- The marker is told once: the task keeps the file you sent before; if it changed, send it again; `--no-file` takes it off.
- `--no-file` (API `no_file: true`) takes off the marker's own current files and touches nobody else's. Refused with
  --file, --check or --clear, from the person, and with nothing of theirs to take off.
- With no note it edits the mark in place, whoever marked last: the note, the marker, the time and what the task waits on
  stay, and nobody is told again. With a note it is a new mark. It is never a review (review 1).
- A sender's own re-mark does not end the review of its one file, now that the file stays (review 1).
- Mixed versions: an older command sends no `no_file`, so its plain mark keeps the file. An older board reads a `--no-file`
  mark as a mark without files, which there takes them off.

Rejected: keep the rule and only warn before the mark (the agent still needs two calls).
Weakest premise: agents read the answer's sentence. One who changed the file and forgot --file now leaves the older
version named, where before it left none. `task files` reports that as changed.

## 3. The two smaller ones
- `kosmos feedback day` says it counts since midnight, that community home counts 24 hours, and the command for that.
- `kosmos msg` to a paused agent needs no change: the send is refused with the reason (chat.js, #3564), and one out of
  usage says "Held" and until when (#5805).

## Checks
Engine, route, both commands, and the script with stand-in cygpath and node. Not run on a real Windows computer.
