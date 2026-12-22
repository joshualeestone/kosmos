# fyiwidth-0871: the --no-reply rule test reads to the rule's end

## Why
The 0.8.71 cut (pin 49b9da8b61, launched 01:26 12-22) failed step 3 at 03:58 on
engine/fyihint-9096.test.js, red alone in 3 of 3 reruns. The test slices 600 characters after
the rule's first line. The rule names three commands, each with the CLI's full path; in the cut
that path is about 120 characters, so the third command (added by #11669, kosmos#11665) starts
past the slice. CI and pre-pr run from short paths and stay green. Product text is correct.

## What
Test only: one helper, ruleText(), returns the rule from its first line to the end of its
closing sentence ("nobody is asked to answer it, so name only who must see it."), asserting the
sentence is present and under 2000 characters on (so it cannot run into a later rule). Both tests
that read the rule use it: the command test and the em-dash test, which had the same 600-character
window and so would have missed a dash in the third command's line in the cut. That sentence was
already asserted, so no coverage is lost, and neither window depends on path length.

## Checks (both arms)
- Old test at a checkout path as long as the cut's: red (3 pass, 1 fail). New test there: green.
- New test at a short path: green.
- Mutants at the long path: `task message --no-reply` broken, and an em dash in the third
  command's line: each turns the new test red.

## Merge and cut
Under the 0.8.71 hold, alone, with `fleet-merge-hold.sh --except kosmos <PR>`, as #11704 did. The
branch is on main c708205cf7, the cut's pushed v0871 bump, so the re-cut pins at this merge and
reads "already 0.8.71" (no second bump).

## Weakest premise
That this is the only cut-only red. The node suite stopped at the first red file, so the shell
part never ran (372 commands); a second cut-only red could still be behind it. The re-cut is the
only place that shows it, and I watch its suite log on Mortals so a red shows in minutes.
