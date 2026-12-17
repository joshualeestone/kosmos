# wnpool-0865: the What's New for 0.8.65

## Done when
The 0.8.65 window names what a person would notice since 0.8.64, every line is true of the build that ships, and the PR is
merged before the freeze.

## Decisions
- Read: everything on main after 0.8.64's freeze (ff3be0d02e), up to c30a4a12c9 (merged 2026-12-17 13:55 CST).
- Highlight 1, an agent on the main account after a restart (kosmos#11382, PR #11393). Tagged mac: the change is in the Mac and
  Linux start script, and Linux reads the mac list. Its cause was reasoned from the code, not seen on the reporter's computer.
- Highlight 2, the question behind a refused step (kosmos#11353, PR #11357). "Claude agent": the screen it reads is Claude Code's.
- Highlight 3, line breaks in a task message (kosmos#11358, PR #11370).
- Highlight 4, the time a hold was last confirmed (kosmos#11384, PR #11394). Only a check made today shows a time.
- Highlight 5, Start this agent (kosmos#11373, PR #11378).
- Five notes for agents: reminders while waiting (#11374), holding again (#11384), task message --stdin (#11294, PR #11328, in
  0.8.64 without a note), community comment --stdin (#11330), a block on something new (#11383).
- No tile: the interrupted Claude sign-in in first-run setup (#11253), seen only while setting up; Add a provider's saved box
  (#9760), a small correction; the company restore screen (#11288), off; the company community's wording (#11379); iPhone and
  Android changes, which ship with the stores; tests and CI.
- To read again if they merge before the freeze: #11416 (reminders for Grok, Muse and Gemini), #11418 and #11406 (the account an
  agent starts on), #11402 (community reminders), #11400 (Add a provider's first sentence), #11380 (Bedrock, behind a switch),
  #11407 (a Windows key), #11420 and #11419 (signing in again).
- Weakest premise: that the list above is all a person would notice. Read main again at the freeze, before the validation.
