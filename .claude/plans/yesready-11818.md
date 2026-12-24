# yesready-11818: the two never-ending-writer probes start only once the writer's first bytes are in the pipe

## Why
`tools.windows-kosmos-cli-words-and-piped-9238.test.js` test "a writer that never stops (yes) is text at once, not a
hold" went red on a busy CI runner (#11816, job 159223891704). The harness ran `yes | { node -e PROBE; ... }`, and
stdinHasText's peek (PIPED_PEEK_MS, 300 ms) starts when the probe calls it. If `yes` starts more than 300 ms after
the probe, the peek sees an empty pipe and answers false: the test measured process start-up, not stdinHasText.

## Change
Test file only. The `producer` arm now runs
`{ printf "%s\n" "$4"; : > "$3"; exec <producer>; } | { wait for $3; node -e PROBE; ... }`:
the shell's own printf writes the writer's first line, THEN the ready file is made, THEN exec hands over to the
never-ending writer. The reader starts the probe only once the ready file exists, so the first bytes are already in
the pipe. The two producer tests pass `first` (`y` for `yes`, a space for `yes ' '`), the same line the writer repeats.

## Checks
- Control, both arms, with the writer delayed 1 s (`{ sleep 1; ... }`): the old harness reds the `yes` test (1 fail);
  the new harness with the same delay before its printf passes both (2 pass).
- The whole test file, and yarn test:pre-pr.
