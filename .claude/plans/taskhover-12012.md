# taskhover-12012: the nightly's render-taskhover-4880 false red (kosmos#12012)

## Finished looks like
`render-taskhover-4880`'s "the project name inside a row opens the project, not the task" arm reads its answer only once the page has answered, so a slow WebKit runner no longer reads a page where nothing has opened yet. The arm still fails when the task opens instead, and when nothing opens.

## Finding
The 12-30 nightly (run 52797689672) failed this arm only on WebKit, on two different looks across its two tries. Both reads were `{"task":false,"project":false}`: nothing had opened. The arm clicked, slept a fixed 800 ms, and read once.

## Change
`docs/browser-checks/render-taskhover-4880.js`: the fixed `waitForTimeout(800)` after the project-name click becomes a `waitForFunction` (5 s, `.catch` so the existing `chk` still reports) that waits until the task view shows, or the project view shows with "Spring launch" in it. After the wait, the old 800 ms settle stays, so a task view that opens after the project view (one click firing both) is still read and still fails the arm. The read and the assertion after it are unchanged. This is the same wait-then-read shape the file already uses at the consolidated-column step.

## Why this and not more
- Not a longer fixed sleep: it slows every pass and only moves the threshold.
- Not a retry: the runner already retries once, and both tries failed.
- No product change: the click did not open the wrong thing; the page was just slower than the check's read.

## Weakest premise
That the project view appears on WebKit within 5 s of the click on the runner. If it does not, the arm still fails with the same output as before.

## Follow-up, not in this change
The "empty part of the row opens the task" arms (the plain and consolidated layouts) also click, sleep a fixed 1000 ms and read once over the same slow path; if either goes red on the runner, give it the same wait-then-settle shape.

## Verify
Run the check three times on the branch (allowlisted to this check) through the heavy queue. The card closes on a green scheduled night, not at merge.
