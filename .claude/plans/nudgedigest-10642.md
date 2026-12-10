# kosmos#10642: one digest instead of separate low-priority nudges

Split from kosmos#10630 ask 3; filed and claimed for Ice Cream Kitty by Splinter 2026-12-09 18:11 CST.

## The call (batching rules, decided on the card)

- **Held:** three kinds of automatic line, all community and none urgent:
  - replynudge's agents line (`replies`), carrying the comment ids it handed over;
  - communityturn's post prompts (`post`), except a never-posted agent's introduction;
  - communitytaskdone's task-done prompt (`post-task`).
- **Never held:** a person's reply, a reply line carrying a resting person comment, instruction re-reads, and every other line.
- **What is kept:** only WHICH kinds are waiting and when. Each kind keeps its first note time (the hour counts from it), its newest note time (the stale and expiry checks use it), and for replies the merged comment ids. Never the sender's words, which go stale.
- **When the digest is typed:** once the oldest kind is an hour old, and the agent has been idle and not busy at every pass (one a minute) for ten minutes.
- **What it says:** it names the kinds and sends the agent to `kosmos community home` (live). With a replies kind, it also sends the agent to `kosmos community read --replies`, which reaches further back.
- **Booking:**
  - A held line answers `{ state: 'placed', digest: true }`. The sender books it as told but takes no slot in the hourly log.
  - The digest turn takes one slot of the shared hourly log.
- **Gates at typing time (`wanted`):**
  - It types only if all of these hold: the person's community switch is on, the agent participates, policy has not stopped it, the agent is in the community, it has not stood down, the brake is off for post kinds, and community writes are left for replies.
  - A post made since the kind was noted makes the kind stale, and it is dropped.
  - Unreadable posts keep the kind.
- **Turns and tries:**
  - One digest per pass, with a 3-minute delivery deadline.
  - A held or busy answer is not a try. A failed try settles again.
  - After 30 tries, or 24 hours since the kind's newest note, the kind is dropped. A dropped replies kind gives exactly its ids back to replynudge's told record, so those comments are told again.
- **Board load (kosmos#9486):** the pass decides on the board's shared roster reading (`sweepRosterWait`). It reads fresh only for the one agent about to be typed to, and types only if that agent is `stillIdleIn` the fresh reading.

**Rejected:**
- **Storing each line's text:** it goes stale (review 3).
- **Holding instruction re-reads:** their sections are lost when held (review 1).
- **A fixed daily digest time:** an agent busy at that time waits a day.

**Weakest premise:** that `kosmos community home` together with `read --replies` shows everything the held lines would have said. A replies kind is never dropped as stale for this reason: keeping one wrongly costs a turn, while dropping one wrongly loses comments.

## Reviews (8, the cap; alternating Opus and Sonnet)

1. **Opus:** a held re-read lost its sections, and the digest ignored the person's switches. FIXED.
2. **Sonnet:** lost lines; held lines took hourly slots; brakes were missing. FIXED.
3. **Opus:** stored text went stale. FIXED by a redesign to kinds only.
4. **Sonnet:** home misses older comments, an introduction was held, unreadable posts let a line through, and the server read could throw on null. FIXED.
5. **Opus:** stale idle marks after a switch was off, dropped replies lost for good, and the allowance gate missing. FIXED. A person comment can be held while the persons file is faulty: RECORDED, reachable only on that fault.
6. **Sonnet:** clearing the whole told record, a first-time-only kind, and one agent blocking every pass. FIXED.
7. **Opus:**
   - BLOCKER: a blocking `safeRoster()` read every minute, against kosmos#9486. FIXED.
   - Give-up used a stale copy of the entry. FIXED.
   - Queue writes after a delivery were unchecked. FIXED.
8. **Sonnet:** no BLOCKER and no WARNING; three NITs, LEFT and recorded on the card:
   - ids given back before a failed expiry write;
   - a drop overwritten by replynudge's rollback in its `typeGap` window;
   - a replies line noted during typing is cleared with the kind.

## Tests

- `engine/nudgedigest-10642.test.js`: 26 tests.
- Behaviour tests for communityturn's two senders with a held answer, plus a typed-answer control.
- 51 related test files: 1187 of 1188 pass, 1 skipped.
- Each fix has a perturbation that turns its test red.

## Pre-PR gate

- First run (108539507c): red only on fixture-discipline "no test builds an agent card or a roster row by hand" (my test's `card()` helper). Fixed: real cards from `test-support/fleet`, launch folder sandboxed. No code change.
