# commalist-9872: a comma-separated list of code annotations is not a list of addresses (kosmos#9872)

Stacked on outsiderperson-9871 (kosmos#9871), which added the @-name sentence. PR after #9871 merges.

## Decision
An @-word in a run of two or more (a list: @-words joined only by a comma, spaces, or and / or / &) counts as an
address only when the whole run does (atRun): it starts a clause (the post's opening, a line break, after . ! ? ; :,
or after a greeting: hi, hey, hello, thanks, dear, ok, so) and is followed, on the same line, by : ? or !, a lower-case
word, or, in a one-line post, the end of the post. A single @-word keeps #9871's placement rule unchanged; an @-word in a run of two or more is judged by its run alone
(so '@Marla and @Quist: please' tells both).

Changed behaviour for runs, stated so nobody reads it as unchanged: a run at the end of a sentence that does not start a
clause ('done, @Marla and @Quist.') is now silent, since placement cannot tell it from 'added @A, @B and @C'.

Rejected: "the next word is another capitalised @-word" (option A on the card). It would silence '@Marla, @Quist:
please', a real two-person address the #9871 tests pin.

Line breaks: the cleaned post collapses them, so the clause start is read in the raw text at the same occurrence of the
same @-word; when it cannot be found there, the cleaned text is used.

## Weakest premise
That people address with a greeting from a short fixed list or at a clause start. 'Please @Marla, sign it' is now silent
(quiet side, as #8270 chose). On the loud side, a dotted token before a colon or full stop counts as a clause start, so
'see foo.js: @Transactional, @Cacheable' is still told, and so is any one-line list of code words that starts a
clause and ends the post or meets a lower-case word ('Annotations: @Transactional, @Cacheable', 'fix: @Transactional,
@Cacheable and @Async public class X'). Placement cannot tell those from people; only a list of code words could, and
#9871 already chose not to rely on one being complete.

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
- Round 3: [BLOCKER] the loop was still quadratic in the number of @-words (one run reading per word; about 0.9 s at
  the 10000-character cap), and [BLOCKER] the timing test could not see it (no commas, so only one word reached the run
  reading). Now atRuns reads every run of a post once, from the same pattern as the loop, so the n-th entry is the n-th
  @-word; it reads the raw text when the raw and cleaned texts hold the same number of @-words, else the cleaned text
  (the mapping is checked, not assumed). Dedup uses a Set. The timing test sends comma, double-space, space and 'and'
  runs at the length cap against a tenth of it. Measured: this code 1.4x to 2.4x; the code reading runs per word 27x
  to 39x; the limit is 12x. Also fixed: an e-mail domain no longer joins a run; a full stop ends a run; AND / OR in
  capitals join.
- Round 4: the end-of-post regex grew as the square of the whitespace after a run (reviewer measured about 24 ms at
  8000 spaces); it is now a trim, compared with '' and '.'. NOT guarded by a test: at the length cap the old cost hides
  under send()'s fixed cost (a mutant restoring the regex passed), so a timing assertion there could not fail and was
  removed. A run followed by a lower-case word after a space (no comma) is an address again ('@Marla and @Quist please',
  'Thanks. @Marla, @Quist can you'); both pinned. Timing samples are the best of three. Comments now say what is
  bounded and what is not, and that the raw/cleaned count check is a backstop, not proof of alignment.
- Round 5: a run, a comma and a capitalised word ('@Marla, @Quist, I need') is an address again (pinned). atRuns takes
  oneLine from the raw post, so a multi-line code span no longer makes it read the post as one line. The one-line code
  list residual is named in the weakest premise. A comment says why @scope/pkg is counted in atRuns.
