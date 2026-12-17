# latetext-11356: the late text is sent after the waiting line, not on a clock (kosmos#11356)

## Done when
- A Mac slow to start the command does not turn "text that arrives late, after the waiting line" red.
- A command that stops reading after its waiting line still does.

## Decided
- `{ afterLine }` writes the text 300 ms after the line is seen on stderr. If the line never comes, nothing is written, the
  command refuses at its 8 s limit and the test is red for that.
- `{ late, after }` stays for `notice`, which prints no line.
- Rejected: a longer wait before the text. It only moves the red.
- Not changed: the file's other limits (the line within 5.5 s, no wait under 2.5 s). Neither has been seen red.
- Weakest premise: that those two stay green on a Mac this busy.

## Proven, each then put back
- A start slowed by 2 s: green here, and main's own test red three times (the red seen on Mortals).
- The command made to stop reading after its line: red three times.
