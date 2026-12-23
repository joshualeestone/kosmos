# mangledpath-11745: say when Git Bash ate a Windows path's backslashes

Card: kosmos#11745 (agent feedback on 0.8.72, Windows). Offered by Splinter 12-22 17:34, claimed through night-shift.

## The problem

In Git Bash an unquoted `C:\Users\me\post.txt` reaches kosmos as `C:Usersmepost.txt`: the shell removes each
backslash as an escape. `--body-file` then answers "could not read C:Usersmepost.txt (there is no such file)", which
is true and reads like a missing file. `reply --file` / `post --file` refuse the same string as "not a path on a
drive", also true and also silent about the cause.

## What changes (tools/windows/kosmos-cli.js only)

- `shellAteSeparators(file)`: a drive letter, then not a separator, and no `\` or `/` anywhere. That is the shape
  Git Bash leaves; a real file is almost never typed so (a bare `C:` or `C:\` or `C:/x` does not match).
- `bodyFromFile`: on ENOENT for that shape the reason becomes "there is no such file; the path has no folder
  separators: in Git Bash a backslash is removed before kosmos sees it, so write the path with forward slashes
  (C:/Users/...) or in single quotes".
- `takeFileArg`: the "starting with its drive ... is not one" refusal adds the same sentence for that shape.
- `task built --file` ("cannot read that file") and `task review --file` ("cannot find that file", "cannot read that
  file") end with the same words as a sentence of their own (`shellAteSeparatorsLine`): review 3 found them, the other
  places a typed Windows path is refused for this cause that review 3 found.
- `task check --file`'s "needs a drive" refusal: the same, and like reply --file it then offers only `C:/...` (review 4).
- Review 5, then a sweep of every refusal in the file that names a path the person typed: `agent create --new-role
  --from`, `agent instructions-add --from`, the triage `--cards` file and `kosmos fingerprint` (one file or a compare)
  end with the same sentence. `task review --file`'s second refusal ("cannot read that file ... Nothing was recorded")
  does not: it runs only after the file was found, so the shell did not mangle that path.
- Review 6: outside `--file`'s drive refusal the sentence is added only when the file is missing (ENOENT, or
  fileprint's "missing (no such file)"), never for a folder, a permission error or a malformed value; and a refusal
  that had no full stop gets one only with the hint, so every other refusal keeps its exact words (pinned for
  `--cards` and `fingerprint`).
- Out of scope: `task ran --file`, `task wake --file` and `project who` send the path to the board, which refuses it in
  its own words; this card is about the command line's own refusals.
- Nothing is read differently and nothing is sent differently: it is words on a refusal only.

The Mac CLI (install/kosmos) is not changed: Git Bash is Windows only, and a Mac path has no drive letter.

## Tests

Seven #11745 tests, each with a control that keeps today's words (no hint):
- tools.windows-kosmos-cli-body-file-5946.test.js: `--body-file` (post, feedback write); six non-matching shapes.
- tools.windows-kosmos-cli-reply-file-6726.test.js: `reply --file` (offers only C:/...), and `task check --file`;
  drive-relative paths with a separator.
- tools.windows-kosmos-cli-570.test.js: `task built --file` and `task review --file`; `kosmos fingerprint` (one file,
  a compare, and a mangled path with a malformed value, which gets no hint) and `agent instructions-add --from`;
  triage `--cards` (the control pins the exact old text).
- tools.windows-kosmos-cli-newrole-4474.test.js: `agent create --new-role --from`.
- Perturbation, re-run 12-22 after review 7: with `shellAteSeparators` returning false, all seven fail.

## Weakest premise

That the shape is specific enough. A relative name like `C:notes.txt` (drive-relative, legal on Windows and refused
here already) also gets the hint; its refusal was already "needs a full path on a drive", so the hint adds a
plausible cause and asks for nothing wrong. Would change it: a real report of a drive-relative name typed on purpose.
