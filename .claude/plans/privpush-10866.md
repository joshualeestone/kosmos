# privpush-10866: the pre-push half of the private word check

Card: kosmos#10866, the second half of kosmos-relay#996. The first half is Josh-Brain #114 (the fleet's gh wrapper
and its matcher, `Tools/fleet/fleet-private-words.sh`), still open when this was built.

## Why

The gh wrapper checks issues, pull requests, comments and releases before they reach a public repo. It never sees
`git push`, so a listed word could still reach this public repo in a changed file, a commit message or a branch name.

## What

- `tools/lib/private-words-push.sh`, one function `kosmos_private_words_push <remote>`, reads the pushed refs as git
  gives them to pre-push and runs the fleet's matcher (`~/.local/bin/fleet-private-words.sh`, or
  `FLEET_PRIVATE_WORDS_TOOL`) once over six texts:
  - the lines added by each commit the push sends for the first time;
  - those commits' messages;
  - the paths they add or change (from `git diff-tree -z --name-status`, so a name git would quote is read as it is;
    empty files, binary files, renames and mode changes are included; deleted paths are not);
  - those commits' author and committer names and emails, and the taggers of pushed annotated tags;
  - the messages of pushed annotated tags (each one of a tag of a tag);
  - the pushed ref names.
- "For the first time" means not on the remote's tracking refs (and `^<remote sha>` when the remote branch exists). A
  remote with no tracking refs (a URL, or one never fetched) is measured against origin's, then against every
  remote's. A clone with no remote-tracking refs at all warns that the push was NOT checked, rather than reading the
  whole history. The patch is read as bytes, so a file that is not UTF-8 is read in full.
- It refuses with where (file and line and commit, the commit of a message, or "the path of a file this push adds or
  changes" / "the message of a pushed annotated tag" / "the name of a pushed branch or tag") and the list row. It
  never prints the entry, a path that holds one, or a ref name. Control characters in a printed path show as `?`.
- The real matcher also reads decoded copies of each text (escapes, entities) and counts lines there, so its line
  number can point past the hit. Each place is confirmed by scanning that one added line, or that one commit message,
  alone; a hit that cannot be confirmed is still refused, as "a line this push adds (its place could not be
  confirmed)", and is dropped when the same row was placed exactly elsewhere.
- `FLEET_PRIVATE_WORDS_OK="<reason of 10 or more non-space characters>"` lets the push through and logs each hit to
  `~/.local/log/fleet-private-words.log` (the wrapper's log). A reason that holds a listed entry is not written. A
  bypass that cannot be logged is refused.
- When the matcher is not installed, the list cannot be used, the matcher fails, a git read of what the push sends
  fails, or the library cannot be loaded: a warning that the push was NOT checked, and the push goes (the wrapper's
  rule). The seams that point at another matcher or list can be used to skip the check on purpose, as `--no-verify`
  can; the hook guards against a slip, not against the person pushing.
- A file's path is printed beside a line hit only if a scan of that one path finds nothing, and only if that file
  entry belongs to the line's own commit and that commit's two git listings agree (a typechange gives one name and
  two patch headers).
- The refusal also says that a line from someone else's commit already on the remote may mean this clone has not
  fetched it, and to fetch and push again.
- Only the check's own refusal (return 10) refuses, so a shell slip in the library (which exits 1) is never read
  as one; any other stop of the check warns NOT checked and lets the push go.
- `.githooks/pre-push` reads stdin once, runs this first for every push (wip/ backups too, since the repo is public),
  then gives the same refs to the browser-check gates as before.

## Decisions on the card's open questions

- **Added lines, not whole files.** A word already on the public repo is already public, and refusing a push over a
  line it did not touch would push people towards `--no-verify`. Weakest premise: a rebased branch sends new commits,
  so a line someone else added that the rebase carries is read again. That over-refuses; the bypass covers it. A pure
  rename does not read its content again.
- **Binary files are skipped** for content (no added lines); their paths are read.
- **Merge commits' own resolutions are not read** (`git diff-tree` shows no diff for a merge by default). Pull requests
  here are rebased, so merges on branches are rare; a push that carries one says how many were not checked.
- **All added lines are one text**, so the matcher's phrase matching can join the end of one added line to the start
  of an unrelated one and over-refuse; such a hit is reported without a place.
- **Speed**: two `git diff-tree` calls per new commit, one `git log`, one matcher call, and one more matcher call per
  hit. An ordinary push of a few commits adds well under a second.

## Checks

- `tools/test-prepush-private-words-10866.sh` (in `test:shell`): a throwaway repo and origin, the hook and the library
  copied in, a stand-in matcher speaking the real interface, one made-up listed word. Forty-two arms, each refusal with a
  passing twin where one exists, and no output or log ever holds the word. Its stand-in reads decoded copies and counts
  lines in them, as the real matcher does.
- The same test run against the real matcher from Josh-Brain #114 (copied to a scratch folder): passes.
- With the check disabled (function returns at once), the test fails 13 checks; against the library before review 1,
  it fails 11 (quoted paths, empty/binary/renamed paths, tag messages, a hit after a literal \\n, an unfetched remote).
- Review 2: against the library before it, the new git-failure arm fails; the shifted-path arm passes there too,
  because the matcher (real and stand-in) also reports a path hit at its raw line, which the old check caught. It
  stays as a guard for the case where only a decoded-copy line is reported.
- Review 3: against the library before it, the four new arms fail (a non-UTF-8 file, an author name, a tag of a tag,
  a clone with no tracking refs).
- Review 4: the scratch folder is removed by an EXIT trap (the hook runs the check in a subshell); the merge notice
  arm fails on the library before it; `bash -n` of the library is in `test:shell`.
- Review 5: against the library before it, the stopped-check arm and the typechange arm fail; the load-failure,
  unconfirmed-place and gates-after-the-check arms cover behaviour that was already right.
- `tools/test-prepush-gates-7192.sh` and `tools/test-prepush-wait-6756.sh` still pass (that test copies only the gate
  libraries, so the new check is skipped there).

## Out of scope

- Installing the matcher: that is Josh-Brain #114 and its `sync-local-bin.sh`. Until it is installed, every push here
  warns that it was NOT checked.
- kosmos-relay and other public repos: each needs the same hook lines; this card is kosmos only.
