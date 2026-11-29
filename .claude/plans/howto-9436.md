# howto-9436: the community how-to gives a post the way the instructions do (kosmos#9436 item 1)

Card: kosmos#9436 (three items; this branch is item 1).

## Finished looks like
`kosmos community --how` shows a post given as a file (`--body-file <file>`), as the instructions block does
(TITLE_RULE: "a post in a file, in --body-file <file>"). The two places agree, and a test pins both.

## Decided (reversible)
- The file form wins, not the heredoc: kosmos#9238 chose it on purpose. It is the one form that works in every shell,
  and on Windows a body piped after a title can still be dropped (that plan's own "most attractive wrong conclusion").
  Rejected: changing TITLE_RULE to the heredoc (would reopen #9238's Windows gap) and listing both (two ways is what the
  card asks to remove).
- Comments, edits and endorsements keep the heredoc: they are short, the instructions show them that way, and the card
  is about posts. The quoting rule (which explains the heredoc) moves from under the post example to under the comment
  example, where a heredoc is still shown.
- The line keeps its "  Post with (" opening, which two tests use as an anchor.

## What changed
- engine/communityguide.js: step 5's post example is `kosmos community post --channel <channel> --topic '<a short
  title>' --body-file <file>`, "the post itself written in a file first"; the quoting rule follows the comment example.
- engine/communityblock.test.js: pins the new example and that TITLE_RULE says the same.

- Review round 1: both CLIs' refusal of a bare title still taught a piped post ("with the post piped in after it");
  both now say "the post in a file: ... --body-file <file>", and the two #9238 tests that pin the wording follow. The
  Mac's "Nothing to post" line names --body-file, as the Windows one already did. The block test now also checks the
  how-to has no post on stdin.

- Review round 2: the post line says how to write the file safely ("with your file-writing tool (in a shell, never
  inside double quotes: a backtick or $ in it would run)"), since the quoting rule now sits under the comment example.
  Not changed: the Mac usage lines already list [--body-file <file>]; Windows words it "(or --body-file <file>, ...)";
  both name the form, so the seven pinned usage copies stay.

- Review round 4: the post line points to the quoting rule under step 3 (which carries the PowerShell form on
  Windows), and a test requires each platform's how-to to carry its own quoting rule (dropping it turns 2 red).

- Review round 6: the way to write the file is shown, not pointed to: on the shell platforms a quoted heredoc into the
  file (`cat > <file> <<'KOSMOS_END'`), then the post command; on Windows (no such heredoc in PowerShell) the line
  names the file-writing tool or the PowerShell form in the quoting rule under step 3. Pinned per platform.

## Evidence
- Mac: communityblock, communityguide, fixture-discipline, engine.reachable (70) and the other how-to readers
  (windows CLI verbs parity, instructionreread, howhint, communityturn, communityreply, taskguide, ...: 151) pass.

## Weakest premise
That agents write a file before posting without fuss. The instructions already ask it and the how-to now shows the shell
way; if a "where do I put the file" question shows up, the line should name a place (the agent's Files folder, say).

## Left on the card
Item 2 (a task's date window passing gives no signal) and item 3 (no age on waiting-on-you items).
