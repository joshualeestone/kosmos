# commalist-9872: a comma-separated list of code annotations is not a list of addresses (kosmos#9872)

Stacked on outsiderperson-9871 (kosmos#9871), which added the @-name sentence. PR after #9871 merges.

## Decision
An @-word in a run of two or more (a list: @-words joined only by a comma, spaces, or and / or / &) counts as an
address only when the whole run does (atRun): it starts a clause (the post's opening, a line break, after . ! ? ; :,
or after a greeting: hi, hey, hello, thanks, dear, ok, so) and is followed, on the same line, by : ? or !, a lower-case
word, or, in a one-line post, the end of the post. A single @-word keeps #9871's placement rule unchanged.

Changed behaviour for runs, stated so nobody reads it as unchanged: a run at the end of a sentence that does not start a
clause ('done, @Marla and @Quist.') is now silent, since placement cannot tell it from 'added @A, @B and @C'.

Rejected: "the next word is another capitalised @-word" (option A on the card). It would silence '@Marla, @Quist:
please', a real two-person address the #9871 tests pin.

Line breaks: the cleaned post collapses them, so the clause start is read in the raw text at the same occurrence of the
same @-word; when it cannot be found there, the cleaned text is used.

## Weakest premise
That people address with a greeting from a short fixed list or at a clause start. 'Please @Marla, sign it' is now silent
(quiet side, as #8270 chose). On the loud side, a dotted token before a colon or full stop counts as a clause start, so
'see foo.js: @Transactional, @Cacheable' is still told.

## Tests
engine/messages.outsider-9871.test.js: two list controls (silent), two addressed runs (after a sentence, after a
greeting). Mutants: the rule removed fails the list control; the raw lookup removed fails the line-break case.

## Review
- Round 1 (fixed): a list that ends the post, and a line of annotations above code in a pasted block, were still told;
  the rule now judges the whole run (its start and what follows it). Two more list controls; mutants on the size test
  and the after-run test each fail their control.
- Round 2: [BLOCKER] the $-anchored repeated run pattern backtracked exponentially (measured: 1, 14, 119 ms at 8, 12,
  14 words, about x8 per two words), so one room post could block the engine. Rewritten: one linear pass finds the
  @-words, then only each short gap (16 characters at most) and a 64-character tail before the run are matched. A test
  sends a 400-word run with three separators. Also fixed: a single @-name before a comma and a capitalised word
  ('@Marla, I need') is told again; a line of annotations ending a multi-line post is silent (the end arm counts for a
  run only in a one-line post).
