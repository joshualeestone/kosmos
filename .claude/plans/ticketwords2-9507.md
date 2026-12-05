# ticketwords2-9507: a ticket window on a time-bounded route is told what helps (kosmos#9507 item 1)

**Done means:** a window opened from another of the person's computers (a ticket session) that is refused on a time-bounded
route is no longer told to sign out of two places, which cannot help it. It is told the two ways that work: at the computer,
or through a fresh sign-in in a web browser. Nothing is let through that was not.

**Decided:** one new sentence, chosen only for a ticket's session: named by the connector, with no time, no second step and no
browser (x-kosmos-session-device) on it; not a cloud machine. No button: nothing on that page does either.
**Not taken:** item 2 (the code typed on the sign-in site). The card says decide after #8728 is seen working.
**Weakest premise:** that a browser signed in to Kosmos+ with both codes opens this computer with a sign-in of its own (read
in the relay's gate and the existing sentences; not walked live).

## Reviews on the earlier branch (ticketwords-9507), carried in the first commit here
- Round 1 (2 WARNINGs, 5 NITs), taken: a sign-in without the newer headers is not a ticket and keeps its words; the browser
  must be one this computer already lets in (Allow is pressed at the computer).
- Round 2 (1 WARNING, 3 NITs): the warning (an old sign-in with an odd device id) stated in the comment; "the computer this
  window shows".

## Reviews on this branch (blind, whole branch each time)
- Round 1 (0 WARNINGs, 4 NITs): a sign-in with a second step and no time is checked against its own named refusal, not
  against itself (bde50b8994).
- Round 2 (1 WARNING, 7 NITs). The warning: two of the conditions that choose the sentence had no test, and each keeps the
  sentence true (a gate session id; not a cloud machine). The reviewer removed each in memory and all 13 tests still passed.
  Taken: an assertion for each, with a control beside the cloud one. Removing either condition now fails 1 of 13 (measured
  with the reviewer's own harness, unmutated control 13 of 13). Also taken: the answer's keys are pinned to code and error,
  so a later stepUpHere or via turns the test red; the comment on the three sign-in arms; the server comment says which way
  works for an old sign-in read as a ticket, and that `recentOnly !== undefined` is a belt no test can reach.

## What the tests pin, condition by condition
no time, no second step, no browser named, a connector that lists the session id, a gate session id, not a cloud machine:
each has a case that fails when it is removed. `recentOnly !== undefined` does not: a route with no bound is answered above it.

## Left, and why
- "authenticator code" is too narrow for a person whose second step is a text. Five older sentences say the same; one
  wording change across all six belongs in a card of its own.
- An account with no second step cannot use the browser way; only "at the computer" works for it. The old sentence had the
  same limit.
- Nothing here was seen in a browser or on a phone; the page and iPhone reads are from source.
