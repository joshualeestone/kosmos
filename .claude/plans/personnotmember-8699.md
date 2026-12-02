# kosmos#8699, second half (12-01): say at once that the person is not a member of a room, and how to reach them

## Why
A second install reported (daily feedback, 12-01, via Splinter) that a room post @-naming its person woke nobody because
the person is not a member of that room. The room-post guide says to @-name whoever you need, so it read as if it would
reach them. Splinter asked for the simpler half first: the command says at once "your person is not a member here; use
kosmos reply". The first half (#8704, served since 0.8.11) sends the names-you notice and told the sender only when the
post woke no agent, and never said how to reach the person.

## Measured on main (8a9f76c7b9) before building
- Named person, post woke no agent: "This post names Dana, ..., who sees every post here; it woke no agent." No reply hint.
- Named person, post also woke @kano: no note at all.
- Header to a name with no About-you name saved: the #8566 sentence, no hint.
- @Dana with no About-you name saved: no note (not changed here; see Rejected).

## The call
- Any agent post that names the person (personWord) is told, whatever else it woke: who they are, that they are not a
  member of this room, that they see it when they read the room, and "To reach them, use kosmos reply." Two forms: one says
  "so it woke no one" when the post woke no agent (no @-named member and no asked author, as delivery decides), the
  other leaves that out.
- Not a reply to the person's own post: it already reaches them as the names-you notice (repliesToPerson).
- The #8566 sentence (a header name that matched no member) ends with the same pointer, since that name may be the
  person's with no About-you name saved.
- kosmos reply is "message the person in your conversation with them (an answer, or one you start)" (install/kosmos), so it
  works with no earlier message.

## Rejected
- Delivering the room post into the person's conversation too (the other half the report suggests). That duplicates a
  room post into a DM, needs its own rules (cooldown, which posts, the phone notice already sent), and is the larger half.
- A note for an @-word that matches no member when no name is saved. Kosmos cannot know the word is the person; that is
  #8566's territory for @-words, a separate change.
- Claiming the phone was or was not notified: the note cannot see the route, the settings or the cooldown.

## Weakest premise
That "they see it when they read the room" is the honest lower bound. With phone notices on they may also be buzzed, and
the note does not say so; it errs toward sending the agent to kosmos reply, which is the safe direction.

## Tests
engine/messages.personmention-8699.test.js (16) and engine/messages.unmatched-8566.test.js (18). Each rule has a mutant
that turns a test red (measured): the reply-to-person skip, the old woke-no-agent gate, the names/also form, the 8566
pointer.

## Review round 1 (opus)
- Fixed: a header to a stranger plus an @-name of the person gave the kosmos reply pointer twice. The #8566 sentence now
  carries it only when the post did not name the person and no About-you name is saved (with one saved, a name that is
  not it is someone else). Tested both ways.
- Fixed: "also names" on a reply that woke no one. Woke-none now uses the rule delivery uses (no @-named member and no
  asked author: answeredAsked moved above the note).
- Fixed: the two CLI fixtures now hold the engine's current #8566 sentence.
- Each fix has a mutant that turns a test red (measured). 37 engine tests, 20 CLI tests pass.

## Review round 2 (sonnet)
- Fixed (nit 1): woke-none reads `!answeredAsked`; the reply-to-person case is already excluded above it.
- Accepted (nit 2): a reply to one's own post that addressed oneself reads "also"; asksMember has the same reading, so the
  note and delivery agree.

## Review round 3 (opus, whole branch): converged, nits only
- Taken (nit 1): the second form no longer says "also", which implied another addressee where a paused room or a departed
  author meant nobody else was woken. The two forms differ only in "so it woke no one"; both mutants (always woke-none,
  never woke-none) turn tests red (measured).
- Taken (nit 2): this plan's "Two forms" line, stale after round 1, rewritten.
- Accepted (nit 3): an About-you name that is wholly an agent's word reads as unsaved, so a stranger header gets the
  pointer it does not need. The sentence is still true.
