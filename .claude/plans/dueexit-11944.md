# dueexit-11944: `kosmos task message --due` argument refusals all exit 2

Card: kosmos#11944 (from Windows 0.8.79 feedback). Follow-up to #11899 (PR #11902).

## The call

`--due` together with `--no-reply` is refused by both CLIs before anything is sent, with exit 2 and the sentence
"--due asks for an answer and --no-reply says none is needed, so use one or the other. Nothing was sent." It joins the
other `--due` argument refusals (given twice, `--due=`, a bad value, no `--to`), which already exit 2.

- Mac: `install/kosmos` `_take_due_flag`, last line. Both callers run `_take_no_reply_flag` (and the leading
  `--no-reply` form) before it, so `KOSMOS_NO_REPLY` is already read.
- Windows: `tools/windows/kosmos-cli.js`, right after `takeDueFlag` in the task message verb, where `noReply` already
  holds both forms.
- The board's 400 for `due` with `reply_expected:false` (server.js) stays as the backstop for older CLIs and direct
  callers.

## Why it was 1

Before this, the CLI sent the message and the board refused it with a 400; the CLI exits 1 for any board refusal. The
"given twice" refusal was the CLI's own, exit 2. Same kind of mistake, two codes.

## Rejected

- Making the CLI map the board's 400 for this case to 2: matches a sentence from another program, and a script still
  pays a round trip for an argument mistake.
- Exiting 1 everywhere: 2 is what every other argument refusal in these CLIs uses.

## Weakest premise

That no script relies on exit 1 for this shape. It shipped in 0.8.79 (today), so the window for that is a few hours.

## Tests

`cli.task-message-due-11899.test.js`, one new test for both CLIs: leading `--no-reply` and `--no-reply` among the
options each exit 2 with the CLI's sentence and never the board's ("not recorded"); nothing recorded, no ask; control:
`--no-reply` alone still sends. Mutations: disabling the Mac check reds only the Mac arm; disabling the Windows check
reds only the Windows arm. Restored, 24/24.
