# wnpool-0860: the 0.8.60 What's New, the last merge before the 0.8.60 cut

## What
`node tools/whats-new-pool.js build 0.8.60` with four new highlights in release/whats-new-pool.json:
1. Answer a form of several questions (#10788, #10885), mac only: the question-form reader is the tmux pane reader.
2. Accept a repeating task's build (#10896), both platforms.
3. Updates finish by themselves (#10868), both platforms.
4. Choices as buttons on Windows (#10878), windows only.
Plus one notesOnly line for `kosmos whats-new`: a closed task takes a file mark and a corrected check (#10891, #10910).
The build also records prod 0.8.59 (Mac and Windows) and marks 0.8.59's four highlights shown.

## Rejected
- Backup reads inside PNGs, office files and PDFs (#10829, #10840, #10873): what a person sees from it is not plain from
  the PRs, and a wrong line is worse than none.
- Phone items (#10863, #10177, #10881, #10860): the iPhone app does not show this window.
- Own rooms sealed from the first share (#10876): its relay half is part one only.

## Weakest premise
That #10788/#10885 are mac only. The form reader is engine/status.js on a tmux pane; Windows sessions are read another
way. If Windows reads them too, the tag only hides a true line from Windows users; it says nothing false.

## Review round 1
- WARNING, fixed: highlight 1 read as any agent; the buttons are for a Claude agent's form only (#10788 and #10885
  measured Claude Code 2.1.345, and another screen is refused). The line now says "a Claude agent".
- WARNING, deferred: highlight 4 describes agent behaviour that #10804 has not yet watched on a real Windows PC. The
  buttons (kosmos reply --option) are served since 0.8.59, and #10878 tells Windows agents to use them, so the line
  describes what ships; the open check on #10804 is confirmation, not a missing piece. Splinter approved the line.

## Review round 2
- WARNING, fixed: the same highlight 4 concern, raised again independently. The line now says an agent "can offer" the
  answers as buttons, which is what the code guarantees; it no longer states agent behaviour as certain.
- NITs kept: the version limit on highlight 1 does not fit 140 characters; the notesOnly rank tie changes nothing; no
  item in the pool carries a linux tag (Linux notes read mac's list in the window anyway).
