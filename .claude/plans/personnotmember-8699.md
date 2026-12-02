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
  member of this room, that they see it when they read the room, and "To reach them, use kosmos reply." Two forms: "names"
  when the post woke no agent, "also names" when it woke one or is a reply.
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
