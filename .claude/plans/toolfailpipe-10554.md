# toolfailpipe-10554: kosmos tool-failed never exits 141

Card: kosmos#10554 (found clearing #10551 in the merge pool; CI run 48213156550, node linux 3/3).

## Finished looks like
`kosmos tool-failed` keeps its "always exits 0" promise when its error arrives in pieces, and sends the first line,
on GNU coreutils as well as macOS. A test makes the old race certain where the reader streams.

## Call
One reader (`head -c 2000`), then the first line by parameter expansion, as the CLI does elsewhere. Rejected: `|| true`
on the old pipe, which keeps a pipe whose failure is expected and hides any other failure in it.

## Verified by
- New test in cli.tool-failed-6071.test.js: the first line, a 400 ms pause, then the rest.
- Control on this Mac (BSD head buffers its input, so the race cannot happen with it): scratch copies with
  `head -c 2000` replaced by `dd bs=1 count=2000`, which streams like GNU head. Old line: the new test fails, 141.
  Fixed line: 5 of 5 pass. Real head, fixed: 5 of 5 pass.
