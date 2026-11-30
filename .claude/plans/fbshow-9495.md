# fbshow-9495: feedback show prints the asking agent's own report (kosmos#9495)

**Problem.** `kosmos feedback show` printed whatever the day held, and the daily ask says to leave today alone when it
prints a report. So the first agent's note silenced every other agent on the computer.

**Change.**
- engine/feedback.js `showText(date, from, all)` and `showArgs(args)`: the caller's own section, headed "Your
  product-feedback report for <day>:"; a sentence when it has none (naming `--all` when another's is there).
- `--all` prints every writer's section under its heading. A caller nobody can name (a person in Terminal) gets the same.
- install/kosmos and tools/windows/kosmos-cli.js both call these two. The daily ask (engine/feedbacknudge.js) says
  "your own report" and names `--all`.

**Rejected.** A `show --mine` flag beside the old default: the ask would still be wrong wherever it is read literally.
Refusing a caller with no identity: a person in Terminal reads reports this way.

**Weakest premise.** An agent whose token names nobody writes the unnamed section, and so sees the whole day.

**Validation.** Focused tests and the repo guards locally (Splinter's ruling on #9486, 2026-11-30 13:26); CI runs the suite.
