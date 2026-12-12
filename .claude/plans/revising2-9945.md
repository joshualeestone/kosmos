# revising2-9945: new input since built, on the iPhone row and the task lists (kosmos#9945, slice 2)

Built on top of slice 1 (branch revising-9945, pull request #9986), which gives the Tasks view's rows `builtInputAt`.

**Finished looks like:** a built task with new input since its latest mark says so (a) on the iPhone's Tasks row, as its own line "New input <ago>." in the title's ink and weight, read by VoiceOver after the row's other lines; (b) on the task lists an agent prints: "(new input since built)" on a built row of the compact and across lists (`--built`, `--all --built`, `--mine --built`), and "[new input since built]" straight after the "[built ...]" tag on the long list when it is asked for the built group (`--state built`), in both CLIs; a task both held and marked built says it on the held lists ("marked built, new input since built" on the compact and across rows, the same tag on `--state held`). On any list an agent reads with its own token, its own message is never new input to it. A row without new input prints and draws exactly as before. One spoken change reaches rows without new input: VoiceOver now ends a row line's sentence before the who-is-left line, where it ran the two together.

**Calls.**
- The iPhone sentence is its own line, not part of the built line: that line is cut at two lines, so after a long note the sentence would never show. The web row shortens the note instead.
- The lists say the fact with no time, as their other marks do.
- The board sends the field on the built and held groups asked for in the list's order (`--built`, `--blocked`, `--state built`, `--state held`) and on the across lists. One transcript read per open row that carries a mark, and on an across row that read also serves its last activity. The plain long list (`kosmos task list <project>`) and `kosmos task files` still read no transcript and carry no field. (The board's own View-all door reads the Tasks view, which has carried the field since slice 1.)
- A task both held and marked built is listed in the held group, so the held lists say it too (review 1).
- VoiceOver: a row line that another follows ends its sentence first, so a note with no stop does not run into "New input" (review 1).

**Rejected.** Sending the field on the plain long list (a transcript read per marked row on the list agents read most). A time on the list rows. Putting the sentence inside the iPhone's built line. The Today tab's ready card, the iPhone task page and `kosmos task show` (not this slice: the task's own page and history already show the message itself).

**Weakest premise.** That an agent who needs this reads `--built` or `--all`, not the plain list. If the plain list is where it is needed, the cost rule has to be reopened: one read per open marked row.

**Would change my mind.** A measured cost of that read on a large project being small, or a report of an agent missing new input because it read the plain list.

**Does not close #9945.** Slice 3 (the hint an agent gets when a message lands on a built task) is still a maybe.

#### Iteration 1
- [LOW] `task files` paid a transcript read per built row for words it never prints --> FIXED (the field needs order=state; pinned)
- [LOW] VoiceOver ran a note with no stop into "New input" --> FIXED (Tasks.spokenLines)
- [LOW] a held and built task was silent on every list --> FIXED (held group gets and prints it)
- [LOW] "read once" was unguarded --> FIXED (a counted read; fails with the hand-over removed)
- [LOW] no test for --mine --built --> FIXED
- [NIT] three checks pin source text --> KEPT (this suite's convention for "the view draws it")
- [NIT] `task show` says nothing --> KEPT, named under Rejected

#### Iteration 2
- [LOW] the words ignored a mark that does not cover the caller (builtForCaller false) --> FIXED in all three printers, pinned
- [NIT] VoiceOver added a second stop after a stop inside a closing bracket or quote --> FIXED (the web row's rule)
- [NIT] the code comment said every list already paid a read; the one-project held lists did not --> FIXED (comment says so)
- [NIT] the closed-row test could not fail on the board's own guard --> NOT FIXABLE AS ASKED: closing drops the built mark, so no closed row reaches that guard (measured: the counted read stayed 0 with the guard removed). The guard stays as a second one, untested, and the test now fails if a closed row ever keeps its mark.
- [NIT] every marked row's transcript was held until the answer was sent --> FIXED (kept for one row only)

#### Iteration 3
- [LOW] comment, plan and a test title said the View-all door carries no field; it reads the Tasks view and does --> FIXED (the three now name only the plain list)
- [LOW] a held row said "new input since built" without saying it is built --> FIXED (held rows of the compact and across lists say "marked built, new input since built")
- [NIT] the spoken label changed for rows with no new input, against the plan --> FIXED (plan says so; the form is pinned)
- [NIT] the board sent the field beside builtForCaller false --> FIXED (not sent; pinned)

#### Iteration 4
- [LOW] on its own list a covered caller that is not the latest marker was told of its own message --> FIXED (the caller's own rows are left out on mine=1; pinned, fails with the filter removed)
- [NIT] "Finished looks like" did not name the held wording --> FIXED

#### Iteration 5
- [LOW] the own-message filter ran only on mine=1, so --built and --mine --built disagreed --> FIXED (every list read with the agent's own token; pinned)
- [NIT] an old key-only token compares names by key, looser than the engine's exact rule --> KEPT, said in the comment: it can only leave a row out, never add one, and it is the rule mine=1 already uses for who the caller is

#### Iteration 6
- [NIT] Clean. Taken: the own-message comment now names the twin-key edge (a named token whose key another agent shares is not matched to a row stored under the key, so its own message can still light its row; mine=1 has the same rule); a test title that claimed more than its body.

## Rebase onto main 12-12, one line resolved by hand
server.js conflicted on the task list's sendJson line: main (kosmos#10880) added `...deliveredRows,` where this branch wraps each row with inputOf. The resolved line keeps both, main's field in main's place. Every other file's change is byte-identical to before (same patch id); server.js differs from the pre-rebase change only on that line, by main's field. Tests on the rebased tree: this branch's four builtinput suites (62 tests) and #10880's three (8 tests) pass.
