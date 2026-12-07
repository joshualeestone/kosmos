# annot-9874: prose lists of code annotations are not addresses (card #9874, item 1)

## Why
The room note "X and Y are not names of any member" judges a run of @-words by where it stands. `Annotations used: @Transactional, @Cacheable and @Async.` stands exactly where `Reviewers used: @Marla, @Quist` does, so placement tells both. Mona Lisa saw both of the card's first two examples still told on a running 0.8.51 board (12-07).

## The call
Two signals that are not placement, in `atRuns` (engine/messages.js). Either makes the whole run code:
1. The sentence the run stands in (same line, after the last . ! ? or ;) names what the @-words are: annotation(s), decorator(s), attribute(s), property wrapper(s), macro(s), directive(s), pragma(s), modifier(s).
2. One word of the run has a capital after a lower-case letter (MainActor, RestController).
Single @-words are untouched (only runs of two or more are judged here).

## Rejected
- A check of the project's own source for `@word`: the note runs on every post, a project may have no source on this computer, and an annotation from a library is in nobody's source.
- Narrowing the plain clause start to request words: review 10 of #9872 kept `Hi team, @Marla and @Quist review this` told on purpose; this would silence it.
- A list of annotation names: endless (said in #9871).

## Not built, by design
`Fixed. @Transactional and @Cacheable were missing` and `In the service, @Transactional and @Cacheable are set`: plain capitalised words, no kind word, and the people line stands in the same place word for word. The test pins the first as still told beside its people line, so a later change has to decide both together.

## Weakest premise
That a sentence holding "attributes" or "modifiers" before a list of @-words is about code. `The attributes owners: @Marla, @Quist` would get no note. Both signals fail toward silence, the side this note has kept since #9872; a name spelled like McDonald silences its list too.

## Measured
- The new test was red on unchanged code (first line: the Annotations used example), green after: engine/messages.outsider-9871.test.js 9 pass, 0 fail.
- Mutants, each alone, file restored after: kind word off (red on the Annotations used line); CamelCase off (red on the RestController line); sentence not cut at a full stop (red on "The annotations are in. @Marla and @Quist please sign.").
- Every engine/messages.*.test.js file run together: see the commit.

## Review 1 (Opus, blind): two warnings, both taken
1. A kind word anywhere in the sentence silenced real addresses that were told before ("The annotations are in, @Marla and @Quist: please sign"). Now the kind word must INTRODUCE the list: a colon straight before the run, and the kind word in that sentence. Four of the reviewer's lines are tests.
2. Two quiet lines could not fail (code words; a weak opener). Replaced with lines that are red without each signal.
NITs taken: a full stop ends a sentence only before a space (Foo.java, v2.1); a kind word cut out of a longer word by the 64-character look-back is none; the identifier spelling also covers URLSession and objcMembers; the duplicate line is gone.
Consequence, said plainly: the card's "Annotations used: ..." and "I added two annotations: ..." are silent; a kind word with no colon before the list is not a signal.
Mutants after the rework, each alone and restored: colon not required, kind word off, CamelCase off, sentence not cut, mid-slice boundary off, no two-capitals shape, no lower-then-capital shape: all seven red, each on a named line.

## Review 2 (Sonnet, blind, whole branch): three warnings, all taken. This SUPERSEDES "The call" above.
1. The kind word only had to be somewhere before the colon ("The annotations are done, reviewers: @Marla and @Quist" lost its note). Now it must be in the clause that ends in the colon: the text after the last comma, the last " - ", or the last . ! ? ; before a space.
2. The spelling signal (MainActor, URLSession) silenced real addresses, because this product's own agents are named like identifiers (PigeonPete). REMOVED entirely. None of the card's five examples needed it. So there is ONE signal now, not two.
3. The look-back boundary had no test that fails without it; it has one now.
In flight, mine: my edit for this round cut seven existing lines out of atRuns; an existing test caught it at once and they are back (the diff against main removes only the `addressed` line and its closer, read).
What the card's item 1 gets: examples 1 and 2 (a list introduced as annotations) are silent. Examples 3, 4 and 5 stay told, by design, and the test pins one beside its people line.
Mutants, each alone and restored: colon not required; kind word off; clause not cut; no comma cut; no dash cut; any full stop cuts; always the start pattern; a cut does not make a boundary; always the mid pattern. All nine red, each on a named line. All messages test files: 203 pass, 0 fail.

## Review 3 (Opus, blind, whole branch): one warning, taken by changing the shape. This SUPERSEDES the clause cut of review 2.
The clause cut listed what ENDS a clause, and leaked for the third round running: a bracket, a quote, asterisks, a long dash, a double hyphen and an earlier colon each let a kind word in an earlier clause silence people. Now one pattern (AT_INTRO) names what MAY stand between the kind word and the colon: at most six plain words (letters and digits, a full stop only inside a word). Nothing else, so there is no list to be incomplete.
Also taken: the kind words are cut to four (annotation, decorator, attributes, property wrapper); directive, macro, modifier and pragma are ordinary English before a colon. The line-break control and the look-back comment are fixed.
Weakest premise now: that six plain words is the right bound, and that "attributes" before a colon is about code.
Mutants, each alone and restored, all twelve red on a named line: signal off; colon not required; no left boundary; slice start counts; post start does not count; any word count; no words allowed; punctuation allowed in words; line break allowed; no inner full stop; directive as a kind word; line-start not a boundary. All messages test files: 203 pass, 0 fail.

## Review 4 (Sonnet, blind, whole branch): no blocker or warning. Converged.
Three NITs, deferred to the card, not taken (a change after the last round would need a round of its own):
1. A second kind word inside the 64 characters, when the first one begins them, is not tried: the code list is then told, as on main. Fails toward the old behaviour and needs an exact 64-character alignment.
2. One arm of the boundary test (`intro.index > 0`) is implied by the next and adds nothing.
3. The comment says "non-letter before it"; an underscore or digit before the kind word counts as that, and a colon glued to the first @-word counts as straight before the run. Consistent with the rule, not said in the comment.
