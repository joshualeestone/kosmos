# commalist-9872: a comma-separated list of code annotations is not a list of addresses (kosmos#9872)

Stacked on outsiderperson-9871 (kosmos#9871), which added the @-name sentence. PR after #9871 merges.

## Decision
A comma after an @-word, or any @-word in a run of several, counts as an address only when its whole run does
(atRun): the run starts a clause (the post's opening, a line break, after . ! ? ; :, or after a greeting: hi, hey,
hello, thanks, dear, ok, so) and is followed, on the same line, by : ? or !, a lower-case word, or the end of the post.
A single @-word before : ? or !, and the one-line opening and end arms, are unchanged.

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
