# Mac refusals that end in two full stops (#11401)

**Goal.** A refusal from `install/kosmos` ends in one full stop, whether or not the board's reason already had one.

**Cause.** The command joins the reason into a sentence and adds a stop. Newer commands took the reason's own stop off
first, with the same loop pasted 15 times; four places took off one; the rest, `kosmos msg` among them, did not.

**Change**
- One helper, `clause <variable>`, with the rule of `clause()` in `tools/windows/kosmos-cli.js` (all closing stops and
  spaces). It replaces the pasted loops and the single trims, and runs where each reason is read.
- `kosmos room pin` held the id it replaces in the variable that also held the reason; the id has its own now.
- `cli.twostops-11401.test.js`: four commands against a stub board, the helper against the Windows one, and a sweep
  that goes red when a reason reaches a joined stop without `clause`.

**Decided**
- Trim in the variable, not inside `say`: `say` also prints paths and people's own words, where two dots can be meant.
- A reason ending in `?` or `!` still gets a stop where it did before. Windows does the same; not this card.
- Messages that print a reason with no stop added are left as they are.

**Weakest part.** The sweep reads the script as text. It cannot follow a reason passed on through another variable, and
a second read of the same variable in another arm of a `case` can hide a missing trim.

**Done when** the new test is green, red on the old command, and the other command-line tests still pass.
