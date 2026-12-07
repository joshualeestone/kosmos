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
