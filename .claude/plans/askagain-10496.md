# askagain-10496: a hold's date to ask again (kosmos#10496)

Feedback from two installs: a hold (for the person, or on something outside) has no date that makes the wait come due.

Measured first: the date already exists. `kosmos task hold <p> <n> --until <date>` (#7180) stores it, and holdstale.js
tells the owner once when it passes ("...and that has now happened. If it should stay on hold, say why on the task").
Two gaps kept it from answering the feedback:
1. No member's instructions mentioned it (they teach --for-you and --suggest only).
2. When the date passed and the hold stayed, nothing gave it a new date, so it went quiet again.

Changes:
- engine/projects.js: one instruction sentence beside --for-you/--suggest, with the UTC meaning of a bare date.
- engine/holdstale.js metText: offers `kosmos task hold <p> <n> --until <date>` when it should stay on hold; never
  on the person's own hold (an agent cannot change it). Re-holding with only --until keeps reason, mark and answer.
- engine/holdagain-10496.test.js.

Rejected: a new "ask again" field separate from --until. It would duplicate the condition, its screen line and its
tell, and two dates on one hold would need a rule for which wins.
Weakest premise: the two installs did not know --until exists. If they knew and wanted a different behaviour
(asking without the "can come off hold" framing), the line's wording is the next change.
