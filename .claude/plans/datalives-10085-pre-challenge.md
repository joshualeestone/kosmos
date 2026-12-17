---
pre_challenge: true
method: challenge-loop
branch: datalives-10085
diff_hash: 901704eaa1a55d361772428670d837dd15d9e4b043b6f6f6e64ac7b49e9f973d
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T11:41:37Z
iterations: 17
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 17 (8 on the first layout, 5 after the design look on the pull request regrouped the list, 4 after CI's named-controls check failed)
**Converged:** Yes
**Fixed:** every BLOCKER and WARNING below except those marked deferred | **Deferred:** 5 | **Asked (awaiting user):** 0

Iteration 7 was stopped once and restarted: validation found that the new test did not load the temp folder helper first, and that fix had to be inside the round.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [BLOCKER] web/index.html - the start signal line left out how far setup got, and the count of agents --> FIXED (e640539bcc)
- [WARNING] web/index.html - company reports were missing from the list --> FIXED (e640539bcc)
- [WARNING] web/index.html - the phone number was missing from the account line --> FIXED (e640539bcc)
- [WARNING] web/index.html - GIF search words do reach us --> FIXED (e640539bcc)
- [WARNING] docs/browser-checks/render-datalives-10085.js - could not see a missing kind --> FIXED: web.datalives-10085.test.js (e640539bcc)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** not measured with blame
- [WARNING] web/index.html - the GIF picture comes straight from GIPHY --> FIXED (d7e1168359)
- [WARNING] web/index.html - "owns and can see" has no code path today --> DEFERRED: the operator's ruling of 2026-10-09, stated as the rule; the plan says the view is off
- [WARNING] web/index.html - our servers see the internet address --> FIXED (d7e1168359)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - the status check-ins were missing --> FIXED (64b26f589f)
- [WARNING] web.datalives-10085.test.js - two senders tied to the wrong line or to nothing --> FIXED (64b26f589f)
- [WARNING] web/index.html - company reports incomplete, and a family gets them too --> FIXED (64b26f589f)
- [WARNING] web/index.html - the count is the total, and agents made by agents count --> FIXED (64b26f589f)
- [WARNING] web/index.html - community names, pictures, kind of business, and a company's own community --> FIXED (64b26f589f)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** not measured with blame
- [WARNING] web/index.html - company reports also carry status and use --> FIXED (20500e4e70)
- [WARNING] web/index.html - the Cloud version said "this computer" --> FIXED, with a check (20500e4e70)
- Duplicate of a deferred finding: "owns and can see"

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - an agent's role is public too --> FIXED (d2929e0c03)
- [WARNING] web/index.html - the daily report removes only the names Kosmos recognizes --> FIXED (d2929e0c03)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** none acted on
- [WARNING] web/index.html - "We don't store your data" read as absolute --> DEFERRED: the operator's own sentence (2026-12-05), with the list right under it; put to them as a question, with another wording
- [WARNING] web/index.html - two sentences about our side cannot be checked in this repo --> not a defect: both read in the server's source the same night

The owner then found two things this round did not: the box said the privacy policy holds the full detail, which it does not (47d7edbf2a), and the temp folder helper (a653411a9d).

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - check-ins go on with Kosmos+ switched off --> FIXED (6cd679cad0)
- [WARNING] web/index.html - reports carry a code that identifies the computer --> FIXED, and the test covers it (6cd679cad0)
- [WARNING] web/index.html - we can tell which agents belong together, and whose they are --> FIXED (6cd679cad0)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0
- Duplicates of the two deferred findings (the headline; "owns and can see")
- [WARNING] web/index.html - "not through us" sits above the Guide and GIF search --> not a defect: the sentence is about your agents, and both exceptions are in the list under it
**Converged** on the first layout. The design look then asked for groups, so the box changed and the loop went on.

#### Iteration 9
**Reviewer model:** sonnet
**Self-generated:** not measured with blame
- [WARNING] web/index.html - the sealed sentence is flat, and "We don't keep it" has no source here --> the first says what we do see since iteration 10; the second was read in the server's source
- [WARNING] web.datalives-10085.test.js - the guard finds senders by address or route only --> DEFERRED: stated in the test and in the plan
- [NIT] web/index.html - the headings skipped a level --> FIXED (f88ddebd30)

#### Iteration 10
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - phone notifications turn themselves on with Kosmos+, so "Only if you use it" was not true --> FIXED: moved, with a link to the switch (3868216d09)
- [WARNING] web/index.html - the agent count has no lasting switch, so "On until you turn it off" was not true --> FIXED: moved, and the line says the next one counts every agent (3868216d09)
- [WARNING] web/index.html - profiles that list the others are public, and the line read as if only we could tell --> FIXED (3868216d09)
- The browser check now opens the switch of every line under "On until you turn it off"; both wrong lines would have failed it

#### Iteration 11
**Reviewer model:** sonnet
**New findings:** 0 fixed
- [WARNING] web/index.html - the agent count is under "Always" though one send can be skipped --> DEFERRED: no heading fits it exactly; the line says both, and the plan gives the reason
- [WARNING] web/index.html - Cloud shows no sealed sentence --> not a defect: it would mislead there, and the browser check requires it to be absent
- Duplicate of a deferred finding: the guard. Its example, the update check, sends only the version it asks for
**Converged** on the second layout. A second design look then asked for three small changes (934c75075e), so the loop went on.

#### Iteration 12
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - the number on a notification counts things that are waiting, not agents --> FIXED (5e06a61ff0)
- [WARNING] web/index.html - follows, votes and ratings go to the community too --> FIXED (5e06a61ff0)
- [WARNING] web/index.html - Share it again appears only after Add your other computer --> FIXED here and in the Kosmos+ box (5e06a61ff0), and in the voice check that reads that sentence (37fa30d08b)
- [NIT] web/index.html - two links both named "Automation" --> FIXED (5e06a61ff0)

#### Iteration 13
**Reviewer model:** sonnet
**New findings:** 0 fixed
- Duplicates of deferred findings: the headline, "owns and can see", and what the sender guard cannot see
- [WARNING] web/index.html - check-ins under "Only if you use it" --> not a defect: they are sent only while the computer is signed in to Kosmos+
- [WARNING] web/index.html - a link to a switch that is not ready yet focuses no switch --> not a defect: it lands on the switch's section; the browser check opens all three links
**Converged** on that version. CI then failed `named-controls`: the Notifications link had the same name as the section button. Fixed (b4316a3509), so the loop went on.

#### Iteration 14
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - "Everything that reaches us" promised more than the box holds --> FIXED: "What reaches us", and the daily report's line names the version and system it carries (6d38ef9d7c)
- [WARNING] web/index.html - a Cloud machine was not told that we see who connects, when and how much --> FIXED, with a check (6d38ef9d7c)

#### Iteration 15
**Reviewer model:** sonnet
**Self-generated:** not measured with blame
- [WARNING] web/index.html - the Kosmos+ box said "end-to-end encrypted" on a Cloud machine too --> FIXED, with a check (8d26de758c; the check's reading corrected in 6fbf93a3b6)
- [WARNING] web/index.html - the Notifications link shows no phone switch without Kosmos+ --> DEFERRED: the line says "With Kosmos+", and without it none are sent
- Duplicate of a deferred finding: "owns and can see"

#### Iteration 16
**Reviewer model:** opus
**Self-generated:** not measured with blame
- [WARNING] web/index.html - check-ins cannot be turned off on a Cloud machine, so "Only if you use it" was not true there --> FIXED: under "Always" there, with a check (a4fa016b6a). Iteration 13 had judged this line right; it is, on a person's own computer only
- [NIT] web/index.html - "No chats", the Guide's ID, and a leftover exception in the Kosmos+ box on Cloud --> FIXED (a4fa016b6a)

#### Iteration 17
**Reviewer model:** sonnet
**New findings:** 0 fixed
- [WARNING] web/index.html - a notification carries a session name too --> not a defect: it is the name the agent was created with, and the line says agents' names
- [WARNING] the plan says the words wait for a yes --> not a defect: the pull request is a draft until then
- Duplicates: the two sentences about our side, and the Notifications link
**Converged**: whole branch, nothing to change.

### NITs (non-blocking)
- [NIT] web/index.html - the account line does not mention payment (iteration 12)
- [NIT] web/index.html - "With Kosmos+ switched off" could say "remote access off" (iteration 8)
- [NIT] web.datalives-10085.test.js - invitestep.js is off by default and sends only a signed request (iteration 8)
- [NIT] web.datalives-10085.test.js - a sender that names neither an address nor a route is not seen; the test and the plan say so (iterations 2, 7, 8)

- [NIT] web/index.html - on an ordinary Linux computer no identifying code is sent, though More says one is; it overstates, which is the safe way round (iteration 16)
- [NIT] web/index.html - a notification also carries its own random ID, which More does not say (iteration 17)
- [NIT] web/index.html - links in the box are 36 px tall on touch, the one in the Kosmos+ box 44 (iterations 14, 16)

### Strengths
- [STRENGTH] The browser check has a control: it finds the headline and the sealed line on an own computer before requiring both to be absent on Cloud
- [STRENGTH] The sender map is compared exactly, in both directions
