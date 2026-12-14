# catchup-11058: the room catch-up note names who wrote what it counts (kosmos#11058 item 1)

**Finished looks like:** a colleague's message that carries "This room has been talking without you: N earlier posts ..." also says who wrote them ("from pigeonpete and angel"; the person as "your person"; at most three names, then "and N more"), and the reader's own posts never count, pinned by a test with a control.

## The call (also on the card)
- Measured first: 11,342 agent posts by 23 senders on this computer's room log match a member's name exactly, and a post is refused unless its sender is a member spelled exactly, so the reader's own post is never counted under its own name. The report most likely took a colleague's post for its own, since the note did not say whose. The fix is the card's second ask.
- A person's post (operator, from 'you') is never the reader's own, even for an agent named "you".
- **Weakest premise:** a Windows-only sender form that could not be measured here.
- Items 2 and 3 split off: #11059, #11060.

## The change
engine/messages.js, the catch-up note in sendPostWithDelivery.

## Tests
engine/roomloop-7246.test.js: own posts not counted (control: others' are, named once each in first-post order); one writer; more than three. engine/messages.test.js #314 updated for the new words. The person's post as "your person", also for a member named "you". Mutations: counting own posts, repeating names, dropping the person's arm, dropping the person's label, cutting at three instead of past three, dropping the name rule: each fails.

## Reviews
1 (opus): no blocker, no warning; the card's claim checked true against sender resolution, outbox replay, federated and other-computer rows (kind external, never counted). Nits taken: names checked by the envelope's own rule; tests for the person's label and for a member named "you".
2 (sonnet, whole branch): no blocker. Warnings taken: a test with exactly three writers; a test for a stored sender outside the name rule (reads "someone"). Nits declined: a name ending in a full stop prints two (names rarely do); a member literally named "someone" or "your person" reads like the fallback (harmless).
