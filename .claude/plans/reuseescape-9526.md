# reuseescape-9526: ci-tree-reuse reads the PR run's scope log in the runner (kosmos#9526)

## Why
#9586 made a failed log read name gh's error. Main's first completed run after it (46720385258, the 0.8.41 pin, 12-01)
said: "could not read run 46709973053's scope log (job 142866488306): the response contains terminal escape sequences;
pass --allow-escape-sequences to output it anyway". The runner's gh refuses a log with colour codes unless told it may,
and the scope log always has them, so main never reused a PR's verdict. This Mac's gh (2.87.2) has neither the check nor
the flag, which is why the read worked locally.

## What
Read as before; if gh's own error asks for --allow-escape-sequences, read once more with it. An older gh never sees the
flag (it would refuse it as unknown).

## Proof
tools/test-ci-tree-reuse-9526.sh: the gh stub plays both: STUB_ESC=1 is the runner's (refuses without the flag, reads
with it), unset is an older gh (refuses the flag as unknown). A runner-style gh reuses run 77; every existing case still
passes on an older gh, so the flag never reached it. Mutants: no retry (the runner case fails); always pass the flag
(every reuse case fails on an older gh).

## Weakest premise
That the runner's refusal is the whole reason. And the retry WITH the flag has only met the test's stub: this Mac's gh
has neither the check nor the flag, so the first main run after this merges is the first real gh to take it. The next main run after this merges says, in its scope job, either the
reuse or the next reason.
