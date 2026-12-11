# iospolicy-10830: the iPhone's AI Policies names the company's provider rule (kosmos#10830)

## Problem
On a company member's iPhone, AI Policies says "No policies here yet." while the company's provider rule (for example
only OpenAI for new agents) is in force on that computer. Split from #10826 item 4, whose board half (branch
adminday-10826, not on origin yet) adds `providers: { names, kind }` to GET /api/policy while a list is in force.

## Call
- ios/Kosmos/AIPoliciesLogic.swift: `Providers` read from the answer's `providers` (200 only; absent means no rule; a
  list with no usable name means no provider allowed). `providerLine` is the page's own sentence, word for word
  (web/index.html acctPolicyNoteText: "Your company allows only OpenAI for new agents in this Kosmos.", "... no AI
  provider ...", names joined "A, B and C", "Your family" on a family's Kosmos). `lead` takes the rule: with nothing
  saved and no company policy, a rule in force means no "No policies here yet." line; a saved list keeps its own
  lead, the rule never counted in it.
- ios/Kosmos/AIPoliciesView.swift: a read-only entry for the rule (its sentence, then "Set by your company in its
  Kosmos policy. Only your company can change or remove it.", the family's words for a family), above the company's
  policy card.
- Until #10826 lands the field is absent and the screen reads as today.

Rejected: reading /api/org `allowedProviderNames` (on main now) instead: the card names /api/policy as the contract and
one read keeps the screen to one request. Kept: the footer hint (it is about adding this computer's own policies,
which a member still can).

## Tests
ios/LogicTests/aipolicies/main.swift: the rule read, the page's sentence (one name, three names, a family, none
allowed), the lead with and without a rule (CONTROL: no rule says No policies here yet. as today), no field, a non-200
answer, the rule not counted in a saved list's lead, and the board page's acctPolicyNoteText holding the same
sentence. 115 of 115. Four mutants (still says none, no family, empty list, any status) all killed.

## Weakest premise
That #10826 lands the field as the card describes it (`providers: { names, kind }`, kind "family" for a family). The
branch is not on origin, so it was not read; if the shape differs, the read changes in one function.
