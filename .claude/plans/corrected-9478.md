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

## Mutants (each red): 12
