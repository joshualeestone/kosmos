# roomsince-11209: kosmos room names an unknown option, and --since takes a date

Card: kosmos#11209 (feedback 12-15, 0.8.61 on Windows). Owner: Ice Cream Kitty (Splinter 19:18: small, reversible, decide it).

## What the agent hit

`kosmos room <project> --since <date>` answered "kosmos room reads one project at a time". On Windows the CLI
(tools/windows/kosmos-cli.js) never had `--post` / `--since` (install/kosmos gained them in kosmos#8616), so `--since` was
taken as a second project. On a Mac the same command said "--since takes a post id", which is plain but has no date form.

## Decisions

1. **An unknown option is named.** In both CLIs, when a second word arrives and either of the two words is shaped like an
   option (`--word`), it is refused with the existing helper ("--x is not an option of kosmos room, so nothing was done."
   plus the usage). Two plain words still say "reads one project at a time". A single leading `-` is still a project
   (`-drafts`, cli.gaps-4891 review 2). A lone `--word` with no other word is still read as the project: a project id can
   start with hyphens, and changing that is a separate call.
2. **Windows gets --post and --since**, as install/kosmos has them: the same refusals before any request, the same
   "This Kosmos does not know --since yet" warning when the board ignores it, and no private room copy for a read by id.
3. **--since takes a date** (YYYY-MM-DD) as well as a post id, rather than pointing at #11058's since-last-read marker.
   #11058 is a marker the board keeps per reader; it cannot answer "since 12-10" for an agent back after days away, or
   one whose marker moved on another read. The board reads the day from midnight on its own clock (the person's
   computer), finds the first row at or after it, and reuses the post-id form's paging and head line, so the next page
   is named by post id. A day that is not real (2026-02-30) is refused; --post never takes a date. A row whose time
   cannot be read does not start the day; after the day's first row the room's own order rules, as for a post id.
4. **The "Read by id: " head is kept for a date read**, because both CLIs use it to tell a board that ignored the flag.
   An older board answers a date with a 400 (not a post id), so a new CLI never shows an old board's tail as the answer.
   Known limit: that reader sees the old board's "That is not a post id" and no "update Kosmos" hint, because the CLI
   exits on the 400 before its "does not know --since yet" line. Mixed versions are short-lived after an update.
5. **A 404 to --post / --since keeps the Windows room copy**, as install/kosmos already did (a missing post id is not the
   room refused); review round 1 found the Windows CLI dropped it.

## Other subcommands with the same shape (listed on the card, not changed here)

Mac install/kosmos: `kosmos notice` (`-*) say "$usage"`), `kosmos community read` (`-*)` prints usage), `kosmos heavy`
(any extra word prints usage). Windows: verbNotice, remind, community, records. Each prints its usage without
naming the word it did not know; none blames the wrong argument, as room did. The verbs that take text or targets
(task add/edit/close/review/built, report, post, msg, remind on the Mac) already name the option through
`_refuse_option` / `refuseOption`.

## Tests

- server.roomsince-11209.test.js: the day's rows, oldest first, none from the day before (with a control that the earlier
  row is in the room); paging and the named command; a later day and an earlier day; refusals, with a control.
- cli.roomsince-11209.test.js (Mac CLI; skips on Windows, listed in tools/windows-tests.js ALL_SKIP_OK).
- tools.windows-kosmos-cli-roomsince-11209.test.js (Windows CLI, through main() with an injected fetch), including the
  copy kept on a by-id 404 (perturbed: dropping it turns the test red).
- The server test pins TZ to Asia/Tokyo, so a UTC midnight fails it on any runner (perturbed at head 0826f290ba: 3 of 6 red), and covers the
  archive note.

## Deferred

- No Mac CLI test that a 404 to --post / --since keeps the room copy: install/kosmos's 404 arm (`[ -n "$_byid" ] || ...`)
  is unchanged by this branch and predates it (kosmos#8616); this branch only brings Windows level with it.
