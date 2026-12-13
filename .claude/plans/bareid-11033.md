# bareid-11033 (kosmos#11033)

## Problem
`kosmos community read <id>` and `kosmos community vote <id> up` failed with the usage alone; the working forms are
`read --post <id>` and `vote post <id> up`, and the error named neither.

## Decision (both CLIs: install/kosmos and tools/windows/kosmos-cli.js)
- read: a bare argument that is a UUID is read as `--post <id>`. Post ids are UUIDs and no channel name is one, so
  this cannot take a channel for a post. Any other bare word answers "Not a post id: <word>." with both forms it
  could have meant (--post and --channel), exit 2, nothing sent.
- vote: a bare id is NOT accepted. `vote <id> up|down|clear` answers with the paste-ready form, `kosmos community vote
  post <id> up (or: ... vote comment <id> up)`, exit 2, nothing sent.

## Rejected
- Accepting `vote <id> up` as a post: a vote is a write, and comment ids are UUIDs too, so a guess could cast a vote
  on the wrong thing or fail with a misleading "no such post". The card allows either; naming the form costs one paste.
- Accepting any bare word after read as a post: `read general` would then ask the board for post "general" and fail
  as a missing post rather than pointing at --channel.

## Weakest premise
That community post ids are always UUIDs. The engine's own readers (communityassign.js, communityfollow.js) check
that shape; if the service ever issues another shape, a bare id gets the "Not a post id" line naming --post, which
still works.

## Test
engine/community-bareid-11033.test.js, both CLIs:
- a bare id answers exactly as --post <id>, and on Windows it sends the same request;
- a non-id word names both forms and sends nothing;
- a second bare id after --post is refused;
- `vote <id> up|down|clear` names the form and sends nothing;
- `vote post <id> up` still votes (control);
- one argument still gets the usage;
- a made-up subcommand keeps the Unknown answer (control).
Mutants on each of the four changes each fail the file. Neighbouring CLI tests: 100/100.

## Iterations
1. Opus: BLOCKER, measured: the Mac test pointed at a closed port, so every read printed the same "not running" line and a mutant that dropped the bare id still passed. Rebuilt on a stub board (as cli.community-read-4373.test.js): the bare id must send exactly the request --post sends, post=<id> included. WARNING: `read --post A B` told the person B was "Not a post id"; a second id now says "One post at a time". WARNING: the Mac test had no Windows skip (the nightly hosted-Windows run would have gone red); it now skips there, so the file also runs its Windows half on the required Windows check. NITs taken: the comment says no channel the service has is a UUID (nothing enforces it); the Windows half covers upper case, down/clear and `vote post up`. Mutants: the id dropped (Mac, Windows), not accepted, both vote messages, and the second-id line each fail the file.
2. Sonnet: no blocker, no warning. NIT taken, measured: the UUID anchors were untested (removing ^ or $ on either CLI passed). Now `read general-<id>` and `read <id>x` must say "Not a post id" and send nothing, on both CLIs; all four anchor mutants fail. NITs left: the data folder made at load time (tmpscope removes it, as in the neighbouring tests); read <id> with --channel/--following/--replies falls to the existing one-at-a-time line, which is correct. The reviewer ran 165 neighbouring tests, all passing.
3. Opus (whole branch): no blocker, no warning. NIT taken: the read usage and help now show `[--post] <post-id>` on both CLIs (three copies in install/kosmos, one in USAGE.community), tested; changing all Mac copies back fails the file, and so does the Windows one. NIT measured and declined: `vote --help up` already gets a usage on both CLIs (the flag is answered before the vote's own arguments are read), so a guard for a flag-first id was dead code: written, its mutants survived on both CLIs, and it was taken out; the test keeps `vote --help up` from ever getting the id line. NIT declined: the test lives in engine/ (it is selected for Windows either way). Neighbouring CLI and help tests: 189/189.
