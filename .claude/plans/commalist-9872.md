# commalist-9872: a comma-separated list of code annotations is not a list of addresses (kosmos#9872)

Stacked on outsiderperson-9871 (kosmos#9871), which added the @-name sentence. PR after #9871 merges.

## Decision
A single @-word keeps #9871's placement rule unchanged. An @-word in a run of two or more (a list: @-words joined only
by a comma, spaces, or and / or / &; an @scope/pkg joins no run) is judged by its run alone (atRuns). The run is an
address when a colon follows it, wherever it stands; or when it starts a clause (the post's opening, a line break,
after . ! ? ; : but not after e.g. i.e. or cf., or after a greeting: hi, hey, hello, thanks, dear, ok, so, cc, fyi,
please, good morning / afternoon / evening; each may be followed by a short phrase and a comma, 'Hi all, ') and is followed, on the same line, by ? or !, a lower-case word, a
comma and any word or a line break, or, in a one-line post, the end of the post.

Changed behaviour for runs, stated so nobody reads it as unchanged: a run that neither starts a clause nor meets a colon
is silent, though #9871 told it ('done, @Marla and @Quist.', 'I asked @Marla and @Quist, they agreed'), since placement
cannot tell it from 'added @A, @B and @C'.

Rejected: "the next word is another capitalised @-word" (option A on the card). It would silence '@Marla, @Quist:
please', a real two-person address the #9871 tests pin.

Line breaks: the cleaned post collapses them, so runs are read in the raw text, which holds the same @-words in the
same order (the cleaned text only collapses whitespace); a count check falls back to the cleaned text.

## Weakest premise
That people address a group at a clause start, after a short fixed list of greetings, or before a colon. A greeting
missing from the list leaves a run silent (quiet side, as #8270 chose). On the loud side, a colon or a sentence's full
stop before a list counts as a clause start, so a one-line list of code words is still told when it ends the post or
meets a lower-case word ('Annotations: @Transactional, @Cacheable', 'Two annotations: @Transactional and @Cacheable are
missing'). Placement cannot tell those from people; only a list of code words could, and #9871 chose not to rely on one
being complete.

## Tests
engine/messages.outsider-9871.test.js: list controls that must stay silent (code lists mid-sentence, at the end of a
post, above code in a pasted block, ending a multi-line post, after e.g.); addressed runs (after a sentence, a
greeting, a short comma-ended opener, before a colon anywhere, before a comma and a line break, before a lower-case or
capitalised word); a package joining no run; a timing test at the length cap. Mutants: the run rule removed, the
after-run test removed, and the runs read once per word each fail a test.

Known quiet-side shapes, not pinned: a run that ends its line with no comma in a multi-line post ('Hi @Marla and
@Quist' then a line break) is silent, since a lower-case next line is also how a line of annotations above code reads.
The fallback to the cleaned text (unreachable while cleanMessage only collapses whitespace) would read line breaks as
spaces, on the loud side.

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
- Round 6: runs that #9871 told and this branch silenced: a greeting line ending in a comma and a line break, 'cc'
  and 'good morning' greetings, a colon after a run that does not start a clause. A colon now addresses a run anywhere;
  a comma before a line break counts; the greeting list grew (cc, fyi, please, good morning / afternoon / evening); all
  four pinned. An abbreviation's full stop (e.g., i.e.) starts no clause (list control). An @scope/pkg joins no run
  (pinned). The plan's false claim ('Please @Marla, sign it' is silent: a single @-word keeps #9871's rule, so it is
  told) is removed, and the Decision now lists every arm.
- Round 7: a short comma-ended opener ('Hi all, ', 'Team, ') before a run now counts as a clause start (pinned); etc.
  and vs. end sentences again (pinned); the timing floor is 5 ms so the ratio measures growth, not send's noise (the
  per-word mutant still fails); the Tests paragraph lists what is pinned and names the unpinned quiet-side shapes.
- Round 7, found while checking the mutant: since round 4's best-of-three, the timing test sent the same text more than
  once, and the room answers a repeated post as a duplicate without reading its @-names. So every sample after the
  first timed nothing, and the per-word mutant passed (2 ms through send, 200 ms when read directly). Each sample now has
  its own text and must return the note; the mutant fails again (39.8x). My round 4 note that this test guarded the
  quadratic path was true only of the round 3 version.
