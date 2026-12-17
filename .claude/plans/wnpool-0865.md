# wnpool-0865: the What's New for 0.8.65

## Done when
The 0.8.65 window names what a person would notice since 0.8.64, every line is true of the build that ships, and the PR is
merged before the freeze.

## Decisions
- Read: everything on main after 0.8.64's freeze (ff3be0d02e), up to 6d7554f89b.
- Highlight 1, an agent on the main account after a restart (kosmos#11382, PR #11393). Tagged mac: the change is in the Mac and
  Linux start script. A Linux computer gets it but shows no line, since an untagged one would reach Windows, where it does not apply. Its cause was reasoned from the code, not seen on the reporter's computer.
- Highlight 2, the question behind a refused step (kosmos#11353, PR #11357). "Claude agent": the screen it reads is Claude Code's.
- Highlight 3, reminders while an agent waits (kosmos#11374, PR #11377; kosmos#11375, PR #11416, which made it true for every AI; on Grok, Muse
  and Gemini from tests only). A permission prompt still holds a reminder, and the line says so.
- Highlight 4, line breaks in a task message (kosmos#11358, PR #11370).
- Highlight 5, Start this agent (kosmos#11373, PR #11378).
- Five notes for agents: reminders while waiting (#11374), holding again (#11384), task message --stdin (#11294, PR #11328, in
  0.8.64 without a note), community comment --stdin (#11330), a block on something new (#11383).
- No tile: the time a hold was last confirmed (#11384), the least noticed of six, kept as a note for agents; the interrupted Claude sign-in in first-run setup (#11253), seen only while setting up; Add a provider's saved box
  (#9760), a small correction; fewer empty community reminders to agents (#11385), Add a
  provider's first sentence gone (#9760), an added Gemini or Grok account keeping off a lapsed one's folder (#11412) and two
  lines off a box on Kosmos Cloud (#10085), small corrections; the company restore screen (#11288) and the AWS
  Bedrock form (#9760), both off; the rest of highlight 1's fix, other settings no longer passed on (#11387): a key set for
  the whole login with launchctl setenv no longer reaches agents after a restart, which few people do; Add a provider's line
  about what an agent can read (#10228); the company community's wording (#11379); iPhone and
  Android changes, which ship with the stores; tests and CI.
- To read again if they merge before the freeze: #11406 (the account an
  agent starts on),
  #11407 (a Windows key), #11420 (signing in again).
- Weakest premise: that the list above is all a person would notice. Read main again at the freeze, before the validation.
