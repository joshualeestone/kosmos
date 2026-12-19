# iphonehandoff-11536: "Write a handoff, then restart" on the iPhone (kosmos#11536)

On the computer, Restart offers "Write a handoff, then restart", so an agent starts fresh without losing its place. The
iPhone's Restart had only the plain one, which comes back with nothing in memory.

## The change (iPhone only; the board's routes are unchanged)

- The Restart dialog offers "Write a handoff, then restart" first, above "Restart <name>".
- It follows the board's flow and words: ask the agent (only a "placed" ask counts), look every 3 s for up to 2 minutes
  until the file is newly written, restart, then point the fresh session at the handoff instead of saying hello.
- While it waits, the page shows a line and "Leave it running", and holds its other controls.
- The board row's footer no longer sends people to the computer for a handoff.

## Where the phone differs from the board, and why

- **The file's time goes back digit for digit**, never turned into a number. The board decides "newly written" by comparing
  times. A time rounded down would make an old handoff read as new, and the agent would be restarted with nothing saved.
  A missing or odd time stops the flow; it is never read as "there was no file".
- **A handoff first seen late restarts nothing.** iOS stops the app while it is put away. If the first look at a written
  handoff comes more than 30 s after the two minutes (counted from before the ask), the agent may have moved on since, so the person is told and chooses.
- **The phone does not lock itself during the wait**, since the person is asked to keep the page open with nothing to touch.
- **A phone waking up may miss its first looks**, so past the two minutes it gives up only
  after five missed looks in a row.
- **Only the computer it began on.** The phone can switch computers during the wait; every request checks.
- **Leaving the page leaves the agent running**, as closing the board's dialog does. The waiting line says to keep it open.
  The board drawn over the app counts as leaving. What the closed page would have said is shown when it is next opened.
- **Every ending that leaves the agent running says to tell it to carry on**, since it was told to stop work. The board does not say this.
- **A restart that gives no answer is not called failed.** The computer answers only when the restart is done, which can
  take longer than the phone's usual 15 s, so this request waits 60 (a plain Restart too). With still no answer, or an error page from something in between, the person is told it may have
  restarted and where the handoff is.
- **The Profile, AI Settings and Files switch is held during the wait**, so the wait and its way out stay in sight.

## Rejected

- Going on with the wait after the page is left: it would restart an agent with nothing on screen to stop it.
- Restarting whenever a handoff turns up: wrong after a long pause, as above.

## Weakest premise

That people keep the page open for up to two minutes. If they mostly put the phone away, they will meet the "only
saw it much later" line, and the wait should then run on the computer instead of the phone.

Android has no restart of any kind yet.
