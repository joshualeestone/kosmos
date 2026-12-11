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
sentence. 115 of 115 at first (121 after review 1). Four mutants (still says none, no family, empty list, any status) all killed.

## Review round 1 (Opus)
No BLOCKER. MAJOR: the rule sat between the lead and the policies it speaks of ("below", "these"), so it read as one
of them: FIXED, the rule now comes first. MINORs FIXED: the rule is cleared when the computer changes; names kept as
the page keeps them (non-empty strings); a providers object with names missing or null is a rule in force with none
allowed, never "No policies here yet"; the page-text check relabelled to what it proves. NITs FIXED: with no kind the
company's kind decides the words; an accessibility identifier; tests for unread and a company policy with the rule.
121 of 121; three more mutants (null names, trimmed filter, no kind fallback) all killed.

## Review round 2 (Sonnet): converged
No BLOCKER, no MAJOR. Taken: names that is there but not a list is no rule (the page shows no sentence without a list);
the rule is cleared on a failed load; a comment on why a blank name is kept. Left: a saved state with an empty list
keeps its own lead (as without a rule; the board does not send it). 122 of 122; the mutant on the list check killed.

## Weakest premise
That #10826 lands the field as the card describes it (`providers: { names, kind }`, kind "family" for a family). The
branch is not on origin, so it was not read; if the shape differs, the read changes in one function.
