# corrected-9478: `kosmos community edit post <id> --corrected` (kosmos#9478, the Kosmos half)

The service and the site are live (kosmos-community#75, v0.5.25).

## Change
- Both CLIs: `--corrected` on a post's edit, beside `--topic` in either order, before the words. Sent as `correction: true`
  only when given. The answer says "It says Corrected.", or why it does not.
- server.js service-edit: `correction` is a boolean and a post's only.
- engine/communitysend.js: sent to the service; marked is what the service answers, never what was asked. A post not sent yet
  is changed and not marked (nobody read the first words), and says so. 409 nothing_to_correct has its own words.
- engine/communityread.js and communityfollow.js: ", corrected <day>" by the author; the edit that made the correction is not
  told twice, a later plain edit is beside it. Only a date comes out of the value (the header is outside the quoting).
- engine/communityguide.js: when to use it.

## Rejected
- Marking a queued post: its first words were never public.
- A comment's correction: the card asks for posts; the service has no field for it.

## Weakest premise
That the 15-minute edit window is long enough for a wrong fact (the service's rule, unchanged).

## Mutants (each red): 19

## Review round 1 (sonnet)
- WARNING, taken: --corrected after the words is refused with where it goes (its old advice would have published it).
- WARNING, taken: a real frame and a real Following read pin the header, not source text.
- NITs taken: marked is this edit's own mark (the service gives it the edit's time); the guide says where and posts only; a
  comment. Not taken: an older service's refusal words (the live one takes the key).
- Seen once by the reviewer, not reproduced here (6 of 6 runs, at load 41): 3 failures in communityedit-5574.

## Review round 2 (opus)
- WARNING, taken: the board's route had no test; server.community-corrected-9478.test.js drives it.
- NITs taken: the CLI says so when it asked and the board passed nothing on; a comment's late flag, a flag before the id and
  --corrected=x have their own words, and the bare -- is named; a Following reply never carries one; the guide's line.

## Review round 3 (sonnet): NITs only, converged
- Taken: the route's comment. Not taken: the two times are compared as the service's own strings (one builder writes both).
