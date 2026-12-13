# dayfix-10972: a one-step title fix beside "Check the day"

Card: kosmos#10972 (split from #10936 item 5), claimed by pigeonpete.

## Problem

#10696 part 2 flags a weekly repeating task whose title names a weekday the rule never runs on ("Monday report" on
Fridays): "Check the day: The title says Monday, but it repeats on Fridays." It names the problem and stops; the agent or
the person retypes the title by hand.

## The call

Offer the fix where the flag is said, worked out by the board once (engine/taskrepeat.js), so the page, both CLIs and
task show cannot disagree:

- titleDayFix(sentence, rule): the title with the named day changed to the rule's day, each use keeping its case and
  plural. Offered only when exactly one distinct day is named, the clash is real, and the result fits the title limit.
- titleFixLine(project, n, fix): the command that makes the edit, the title single-quoted. A title holding a single
  quote gets the title and the command's shape instead, since no one quoting works in bash, zsh and PowerShell alike.
- Route answer: title_fix, title_fix_line beside title_clash. Task list: repeatTitleFix. CLIs print the line. Task show
  adds "Fix the title". Task page: a button saving through the existing /text route.

## Rejected

- Fixing when two days are named ("Tuesday and Thursday sync" on Fridays): which day meant Friday is a guess. Flag only.
- Changing the rule to match the title instead: the rule is the person's (#4787), and the card asks for a title fix.
- Saving the fix automatically: a title is the person's words; a button they press, or a line the agent runs.

## Weakest premise

That one distinct named day is always the one the rule replaced. "Monday report, sent Friday" on a Friday rule: no
clash (the rule's day is named), so no fix. "Monday retro notes" for a Friday rule that collects Monday's retro: the fix
would be wrong, but the person sees the exact title on the button before pressing it.

## What would change my mind

A user reporting a fix offered for a title whose weekday was deliberate. Then the button would need a "keep the title"
that silences the flag for that task.
