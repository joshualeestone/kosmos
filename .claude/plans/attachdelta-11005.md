# attachdelta-11005 (kosmos#11005, part 2)

## Finding
PR #11016's CI printed the pm brief by section for one commit: Linux 42,300, Windows 42,402, every section equal after
the platform delta except dmfiles (3,387 against 3,489). The 102 is one Windows-only sentence in engine/dmfiles.js's
attach paragraph (PowerShell does not expand ~), which the delta did not cover.

## Decision
Build the paragraph per platform (attachParagraph(platform)) and add its difference to the test's PLATFORM_DELTA, the
same way the working rules and the community block are. No brief text changes on any platform.

## Rejected
- Dropping the sentence on Windows: it is real guidance (a ~ path is refused there, measured in #6726).
- Raising the delta by a literal 102: it would go stale with the next edit to the sentence.

## Weakest premise
That this paragraph is the only remaining platform difference. This PR's own Windows CI prints the figure: it must read
42,300 in the Mac form there too, or a further section differs and the by-section line names it.

## Iterations
1. Opus: no blocker, no warning. NITs: a comment still said "two" platform texts; "102" is 100 characters and two line ends. Both taken.
2. Sonnet: no blocker, no warning. NIT: the commit message's sign (the delta is -102 on Windows). Taken in the squash.
