# revising-9945: a built task that has had new input says so (kosmos#9945, slice 1)

**Finished looks like:** on the Tasks screen, an open task carrying a built mark that has had new input since it was last marked built says "New input <ago>." on its built line and "new input since built" in its meta line; nothing else about the eight tiles, their words or their order changes; with no new input every path is as on main.

**The rule (engine/tasks.js `builtInputSinceOf`):** new input is a task message that is not acknowledgement-only, an edit of title or detail, or a done-when change, recorded strictly after the latest mark, by a known writer who is not the latest marker. Any mark that restamps the built time clears it, whoever makes it. A wait-only correction does not restamp and does not clear.

**So the marker can clear it by marking again unchanged:** an identical re-mark with new input present is recorded (`sameAgain`), tells nobody, and keeps an unchanged commit's landing time. With no new input it is main's no-op.

**Rejected:** a ninth tile, moving the task to In progress, dropping the mark when a message lands, a new command for agents, inferring that the task "may change again".

**Weakest premise:** that the new facts arrive on the task. Given in a room or a direct conversation, nothing links them to the task and the row stays quiet.

**Slices left (on the card):** 2, the iPhone row and `kosmos task list`; 3, maybe, the hint an agent gets when a message lands on a built task.

**Does not close #9945.**
