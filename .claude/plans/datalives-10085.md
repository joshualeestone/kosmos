# datalives-10085: Settings says where your data lives

Card kosmos#10085. Draft for Josh: the words wait for his yes, the rest does not.

## What changes
1. Settings, Computer: a first box, "Where your data lives". Josh's sentence, what stays on this computer, Kosmos Cloud
   and a company's Kosmos as plain lines, then what does reach Kosmos, each with its off switch if it has one.
2. On a Cloud machine the box leads with "Your Kosmos is on a machine we run for you", because the sentence is not
   true there.
3. Settings, Kosmos+: the "Private by design" box said "Your work stays on this computer" on a Cloud machine too. It
   now names the machine, and links to the full list instead of growing a second copy of it.

## Where each line comes from
The facts table on the card (2026-12-17), measured from the code. A line with no row there does not go in.

## Decided
- No company check: GET /api/org spends one-time notes, so the line reads "if your company manages Kosmos on this computer" and is
  always true.
- Cloud is written "on a machine we run for you", with nothing about how it is stored or protected.
- "The company owns and can see" is Josh's ruling of 2026-10-09, stated as the rule it is. The view itself reads the
  company backup, which is off.
- Not "and cannot see it": the daily report and Cloud make it untrue.
- GIF search is listed: the app sends the words to us whenever somebody uses it, whether or not our side answers yet.
- "We don't keep it" (the Guide) and the country are about our side: read from the coordinator and the site for the facts
  table on the card, not from this repo.
- Backups are not listed: personal backup is off unless turned on for a computer, and company backup is off. Each needs
  its line when it is on for people. The company switch is on our side, not in this repo, so no test here fails when it
  is turned on: re-read the box first.
- Connection check-ins are written twice: they stop with Kosmos+ on a person's own computer, and a Cloud machine refuses
  to turn them off, so there the line is under "Always".

- The list is in three groups, by what a person can do: on until you turn it off, only if you use it, always (Mona Lisa's
  design look on #11359). The hard part of each line stays in view ("it can mention your work", "public", "can't be turned
  off"); the rest is under More at the end of the line. Not one "show more" over the whole list: on this subject that
  would read as hiding it. "Automation" and "Notifications" open the switch itself.
- A line goes under "On until you turn it off" only if it links to its switch; the browser check opens each one. So the
  agent count sits under Always: its box skips one send, and the next one counts every agent.
- More sits inside its sentence, not on a row of its own: a row each saved almost nothing on a phone. Cutting further
  would put the hard part behind a click.

## Weakest part
The list is words, not a reading of the switches. web.datalives-10085.test.js fails when a new file names one of our
addresses or routes, but not when a file that names neither builds what is sent, or a listed file starts sending more.
