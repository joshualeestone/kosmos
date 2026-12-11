# privpush-10866: the pre-push half of the private word check

Card: kosmos#10866, the second half of kosmos-relay#996. The first half is Josh-Brain #114 (the fleet's gh wrapper
and its matcher, `Tools/fleet/fleet-private-words.sh`), still open when this was built.

## Why

The gh wrapper checks issues, pull requests, comments and releases before they reach a public repo. It never sees
`git push`, so a listed word could still reach this public repo in a changed file, a commit message or a branch name.

## What

- `tools/lib/private-words-push.sh`, one function `kosmos_private_words_push <remote>`, reads the pushed refs as git
  gives them to pre-push and runs the fleet's matcher (`~/.local/bin/fleet-private-words.sh`, or
  `FLEET_PRIVATE_WORDS_TOOL`) once over four texts:
  - the lines added by each commit the push sends for the first time (commits not already on the remote;
    `^<remote sha>` when the remote branch exists, `--not --remotes=<remote>` always);
  - those commits' messages;
  - the paths they change;
  - the pushed ref names.
- It refuses with where (file and line and commit, the commit of a message, or "the path of a changed file" / "the
  name of a pushed branch or tag") and the list row. It never prints the entry, a path that holds one, or a ref name.
- `FLEET_PRIVATE_WORDS_OK="<reason of 10 or more non-space characters>"` lets the push through and logs each hit to
  `~/.local/log/fleet-private-words.log` (the wrapper's log). A reason that holds a listed entry is not written. A
  bypass that cannot be logged is refused.
- When the matcher is not installed, the list cannot be used, or the matcher fails: a warning that the push was NOT
  checked, and the push goes (the wrapper's rule).
- `.githooks/pre-push` reads stdin once, runs this first for every push (wip/ backups too, since the repo is public),
  then gives the same refs to the browser-check gates as before.

## Decisions on the card's open questions

- **Added lines, not whole files.** A word already on the public repo is already public, and refusing a push over a
  line it did not touch would push people towards `--no-verify`. Weakest premise: a word added by someone else's
  commit that this push rebases over is read again (a rebased branch sends new commits). That over-refuses; the
  bypass covers it.
- **Binary files are skipped**: `git log -p` shows them as "Binary files differ", with no added lines.
- **Merge commits' own resolutions are not read** (`git log -p` shows no diff for a merge by default). Merges on
  branches here are rare (pull requests are rebased); a word in a resolution would still be read when its lines reach
  a later commit's diff.
- **Speed**: one `git rev-list` per ref, one `git log` for messages, one for diffs, one matcher call. An ordinary push
  of a few commits adds well under a second.

## Checks

- `tools/test-prepush-private-words-10866.sh` (in `test:shell`): a throwaway repo and origin, the hook and the library
  copied in, a stand-in matcher speaking the real interface, one made-up listed word. Twenty arms, each refusal with a
  passing twin, and no output or log ever holds the word.
- The same test run against the real matcher from Josh-Brain #114 (copied to a scratch folder): passes.
- With the check disabled (function returns at once), the test fails 13 checks.
- `tools/test-prepush-gates-7192.sh` and `tools/test-prepush-wait-6756.sh` still pass (that test copies only the gate
  libraries, so the new check is skipped there).

## Out of scope

- Installing the matcher: that is Josh-Brain #114 and its `sync-local-bin.sh`. Until it is installed, every push here
  warns that it was NOT checked.
- kosmos-relay and other public repos: each needs the same hook lines; this card is kosmos only.
