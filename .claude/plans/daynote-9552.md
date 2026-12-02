# daynote-9552: an agent's own line for work done outside Kosmos (kosmos#9552)

**Problem.** `kosmos feedback day` shows an agent's conversation with its person and the tasks it changed. Work outside
Kosmos (code, builds, reviews) does not show, so a build day reads as idle. Measured 11-30: after four pull requests and a
card sweep, my own day read "nothing today" and "Tasks you changed today: none".

**Checked first (the card asks):** a task message reaches the day view, but only as a kind on a task ("said"), and only for
work that has a Kosmos task. So it does not carry the need.

**Change.** `kosmos feedback day note "<what you did>"` in both CLIs (install/kosmos, tools/windows/kosmos-cli.js), backed by
engine/feedbackday.js addNote: one row { at, by, text } in <data root>/day-notes/<local date>.jsonl, under the asking agent
(recordWho). The digest lists the agent's own notes for the day with their times, and when there are none says how to add
one. hadDay counts a note as a day. Nothing is sent; nothing watches shells, repositories or files (Splinter's review).

**Limits.** One line of at most 300 characters (refused, not cut), whitespace and control characters (C0, DEL, C1) become
one space, at most 20 a day per agent.

**Rejected.** Reading git or the shell to work it out (would watch a person's private work, and guess).

**Weakest premise (Splinter's).** That agents use it unasked. The empty-day line names the command. If a week of reports
shows no notes, take it out.

**Residual.** Two notes sent in the same instant at 19 can make 21. A time-zone change near midnight can hide a note.
