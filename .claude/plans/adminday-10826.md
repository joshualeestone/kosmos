# adminday-10826: the app half of kosmos#10826 (an admin's first day)

Card kosmos#10826, claimed:kano (routed by Liu Kang m9621 from Splinter). The app part first: items 3, 4 and 5.
Items 1, 2 and 6 are the console's (kosmos-relay) and are not in this branch.

## Finished looks like

- Item 3: an ordinary member's Settings, Your company, shows no admin key block: no "make your admin key here" and
  no "Finish signing in ... then make your admin key". An admin's computer is offered it as before. A key already
  kept on a computer is still shown, whatever the role.
- Item 4: on a member's computer whose company policy limits the AI providers, AI Policies names that rule ("Your
  company allows only OpenAI for new agents in this Kosmos."), read-only and "Set by your company", instead of "No
  policies here yet".
- Item 5: New agent says the same line under its provider menu before anything is filled in, and its untouched
  default opens on a provider the list allows (one with an account first).
- Tests for each, with controls; the related existing tests still pass.

## Calls made

- Item 3 gates on the enrollment record's coordinator role (`rec.role === 'admin'`). The route's comment says the
  approval list escrowd keeps is seeded apart from that role, so the role still does not decide who may APPROVE; it
  only decides who is OFFERED a key. Rejected: hiding the block from everyone not on escrowd's list (the board cannot
  read that list). Weakest part: someone seeded on escrowd's list whose coordinator role is not admin (member,
  reviewer or recovery; orgenroll.ROLES) no longer sees the Make button; they can be made an admin in the console.
  The card asks for admins only, so reviewer and recovery are not offered either. A record with no role (cleanRole
  gives null for a missing or unknown one) is offered nothing until the hourly refresh writes the role Kosmos+ sends.
  The same lag holds for a role changed in the console: a promoted member waits up to an hour for the Make button,
  and a demoted admin keeps the offer as long. What would change my mind: a ruling that the escrowd list, not the
  role, should decide who is offered.
  The POST (make) is not gated: there is no button for a member, and the role is not an authority for making.
  A member's computer that holds a stuck key (unreadable, another company's, its file gone) still sees the block, so
  the key can be set aside, but its lines promise no new key (adminkey SAY.*Member, through withoutMake with the
  role) and the "make your admin key here" line is hidden (the GET's `member`), review 5.
- A kept New agent form (kosmos#8040) keeps its provider; createKeptRestore puts back only the account and model, for
  whatever provider is selected, so a kept forbidden provider moves only when it was a default, not a pick.
  Accepted (review 8): the restore runs after the policy read, which is bounded at 3 s. The restore already waited on
  the accounts read before this branch, so a pick made while the form is still loading could already be put back over;
  this widens that window only when the board's own policy read is slow. What would change my mind: a report of a
  kept form putting back over a pick, which would call for a touched-since-open check in createKeptRestore.
- Add a provider (acctPolicyNote) still reads /api/org, as before this branch, and so can spend the one-time notes;
  not changed here (it predates this card).
- Item 4 uses Add a provider's own sentence (acctPolicyNoteText), so the two screens never disagree, and shows it as
  a read-only entry like the company's policy entry. It is not counted in "Every agent gets ..." because it is not
  handed to agents as words.
- Item 5 reads the ids from /api/policy (`providers.ids`, beside the names), through one server helper
  (orgAllowedProviders) shared with /api/org. NOT from /api/org: its GET spends the one-time notes (stoppedFor,
  leaveRefused) that Settings, Kosmos+ exists to show (review 3); a server test pins that a /api/policy read spends
  none. Options are not disabled: several painters own their enabled
  state (vendor switches, Swarm gate, Antigravity, Muse), and a second gate on top of them is a larger change than the
  card asks for. A deliberate pick of a forbidden provider is left; create still refuses it saying why. A provider
  restored from the saved preferences (#3081) is a default, not a pick (CREATE_PROVIDER_TOUCHED stays false), so a
  saved forbidden provider is moved too: the move runs after every other default, and applyCreateProviderUI refills
  the account and model menus for the provider it lands on. The move's test runs it on the value alone, however the
  value got there.
- New agent reads /api/policy once per open of the form, beside its accounts read: one small local read that changes
  nothing on the board. Not cached: a cached answer could say a list that has since changed.
- Known gap (review 3): the move considers only options enabled when that read lands. Gemini by subscription, Meta
  Muse and the compatible-API providers are enabled by their own reads (agyAsk, museCreateAsk, compatAsk), which the
  move does not wait for. A company allowing only one of those can leave the form on Claude; Create agent then refuses
  it, saying why, and the line above the menu already names the allowed provider. Waiting on every vendor read before
  the default settles is a larger change than the card asks for.
- Known gap (post-cap review): a policy read slower than the 3 s bound still says its line when it lands, but the
  default is not moved for that open (the menu stays on the default, and Create agent refuses it saying why).
- Item 6 is the console's words, but its promise ("usually within about an hour") holds only while the board asks
  hourly, so this branch pins the board's half: server.adminday-10826.test.js fails if ORG_REFRESH_MS goes past an
  hour, naming the console's sentence.
- The iPhone app's AI Policies (ios/Kosmos/AIPoliciesLogic.swift) has the same "No policies here yet" and is not
  changed here. It is raised with Liu Kang in the hand-off for a card of its own.
- /api/policy sends the list to the screen only (isViaScreen), as /api/org does.
- Browser check: docs/browser-checks/render-adminday-10826.js (hermetic), items 4 and 5 with a no-list control.
