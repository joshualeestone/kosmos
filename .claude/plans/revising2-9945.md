# revising2-9945: new input since built, on the iPhone row and the task lists (kosmos#9945, slice 2)

Built on top of slice 1 (branch revising-9945, pull request #9986), which gives the Tasks view's rows `builtInputAt`.

**Finished looks like:** a built task with new input since its latest mark says so (a) on the iPhone's Tasks row, as its own line "New input <ago>." in the title's ink and weight, read by VoiceOver after the row's other lines; (b) on the task lists an agent prints: "(new input since built)" on a built row of the compact and across lists (`--built`, `--all --built`, `--mine --built`), and "[new input since built]" straight after the "[built ...]" tag on the long list when it is asked for the built group (`--state built`), in both CLIs. A row without new input prints and draws exactly as before.

**Calls.**
- The iPhone sentence is its own line, not part of the built line: that line is cut at two lines, so after a long note the sentence would never show. The web row shortens the note instead.
- The lists say the fact with no time, as their other marks do.
- The board sends the field only on lists that already pay a read per row: the built list and the across lists. The plain long list (`kosmos task list <project>`) and the View-all door still read no transcript and carry no field, which slice 1 pinned.

**Rejected.** Sending the field on the plain long list (a transcript read per marked row on the list agents read most). A time on the list rows. Putting the sentence inside the iPhone's built line. The Today tab's ready card and the iPhone task page (not this slice).

**Weakest premise.** That an agent who needs this reads `--built` or `--all`, not the plain list. If the plain list is where it is needed, the cost rule has to be reopened: one read per open marked row.

**Would change my mind.** A measured cost of that read on a large project being small, or a report of an agent missing new input because it read the plain list.

**Does not close #9945.** Slice 3 (the hint an agent gets when a message lands on a built task) is still a maybe.
