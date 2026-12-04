# commalist-9872: a comma-separated list of code annotations is not a list of addresses (kosmos#9872)

Stacked on outsiderperson-9871 (kosmos#9871), which added the @-name sentence. PR after #9871 merges.

## Decision
A comma after an @-word counts as an address only where a clause starts, measured at the start of the run of @-words
the word belongs to: the post's opening, a line break, after . ! ? ; :, or after a greeting (hi, hey, hello, thanks,
dear, ok, so). The colon, ? and ! arms, the one-line opening and end arms are unchanged.

Rejected: "the next word is another capitalised @-word" (option A on the card). It would silence '@Marla, @Quist:
please', a real two-person address the #9871 tests pin.

Line breaks: the cleaned post collapses them, so the clause start is read in the raw text at the same occurrence of the
same @-word; when it cannot be found there, the cleaned text is used.

## Weakest premise
That people address with a greeting from a short fixed list or at a clause start. 'Please @Marla, sign it' is now silent
(quiet side, as #8270 chose).

## Tests
engine/messages.outsider-9871.test.js: two list controls (silent), two addressed runs (after a sentence, after a
greeting). Mutants: the rule removed fails the list control; the raw lookup removed fails the line-break case.
