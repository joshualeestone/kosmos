# Mac refusals that end in two full stops (#11401)

**Goal.** A refusal from `install/kosmos` ends in one full stop, whether or not the board's reason already had one.

**Cause.** The command joins the reason into a sentence and adds a stop. Newer commands took the reason's own stop off
first, with the same loop pasted 15 times; four places took off one; the rest, `kosmos msg` among them, did not.

**Change**
- One helper, `clause <variable>`, with the rule of `clause()` in `tools/windows/kosmos-cli.js` (all closing stops and
  spaces). It replaces the pasted loops and the single trims, and runs where each reason is read.
- Review 1 found joins the first version missed: the community commands (the reason is in `out`, which holds the
  board's text on success, so it is trimmed only once the success arm has left), the joins in inline node (the same rule as a
  `replace`), and `builtLeftWhy`. Windows trims in `refusedBy`; the places it reads a reason directly now use
  `clause` too.
- `kosmos room pin` held the id it replaces in the variable that also held the reason; the id has its own now.
- `cli.twostops-11401.test.js`: eight commands against a stub board; the same and six more from the Windows command
  through its injected fetch; the helper against the Windows one; and a sweep of each script that goes red when a reason
  it recognises reaches a joined stop untrimmed.

**Decided**
- Trim in the variable, not inside `say`: `say` also prints paths and people's own words, where two dots can be meant.
- A reason ending in `?` or `!` still gets a stop where it did before. Windows does the same; not this card.
- `kosmos records` had the opposite fault: Windows took the reason's stop off and added none. Both now end in one.
- "We could not reopen that room" prints the reason as it came, the same on both, so it is left as it is.

**Weakest part.** The sweep reads the script as text. It cannot follow a reason passed on through another variable, and
a second read of the same variable in another arm of a `case` can hide a missing trim. It knows a reason by the name of
its variable or of the board's field, so one read from a field with another name is not seen.

**Done when** the new test is green, red on the old command, and the other command-line tests still pass.
