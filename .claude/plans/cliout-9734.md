# cliout-9734: kosmos CLI output that hides what a command did

Card: kosmos#9734 (12-02 agent feedback). Measured on main ba874766d5 first (card comment 7363005193).

Done when: each of the five prints one clear line saying what happened (with the task number where one exists),
each with a test, on install/kosmos and the Windows CLI.

- 1 task add long title: already names the number. Pinned.
- 2 task built: already says "Marked task N ... built" (plain and every --waiting). Pinned.
- 3 task list <project> <word>: a non-filter word listed every task. Now refused, naming the filters; held words
  point at --state held.
- 4 project role refused: only the refusal line. Pinned against a stand-in board (a real refusal needs an agent
  identity the sandbox has none of).
- 5 post <project> with piped text and no --stdin: was the usage line; now "Nothing was posted: the message is
  missing. Text piped in is read only with --stdin: kosmos post --stdin <project> ...".

Test: cli.output-9734.test.js (5). Control: on main, 3 and 5 fail; 1, 2, 4 pass.
Weakest premise: that 1 and 2 were seen on an older build; the pinning tests cover the shapes measured.
