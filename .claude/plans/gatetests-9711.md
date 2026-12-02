# gatetests-9711: pin the coded timeout path and the reason-null parse in the agent-online gate test

Card: kosmos#9711, the follow-up to #9701's last review round. Stacked on #9712 (branch reasoncode-9701); its PR opens
after #9712 merges. Tests only: `tools/staging-agent-online-check.sh` is unchanged.

## Problem

The card named two gaps in the arms #9701 added to `tools/test-staging-agent-online-check.sh`. Read against the
gate, only one is real:
- **Not a gap (the card's premise was wrong):** the coded trust-word arm expects "not the trust prompt", and only the
  timeout sentence prints that phrase (the per-poll line says "not trust, reason ..."). So the arm already pinned the
  timeout path, and the word path (WEDGED at once, or a HOLD) could not pass it. Found by this branch's first review.
  The arms are still tightened, as below, so each states the path it guards in its own assertions.
- **A real gap:** the `reason: null` idle arm exits 0 with or without the code routing, so the tab split on a null
  field was not exercised.

## Call

- Both coded needs_you arms (trust words, limit words) expect the timeout sentence, "still waiting on a question that
  is not the trust prompt at", and reject the message the older-board word path would print (`WEDGED` for trust
  words, `usage or rate limit` for the hold). Neither can pass on the word fallback.
- A new state, `coded-null-tab`: a needs_you with `reason: null` and a `because` holding a tab (the JSON escape,
  decoded by the gate's node reader). The arm expects the per-poll line with `reason 'none'` and both halves of the
  sentence, tab included.
- The `reason: null` idle arm stays as a regression check.

## Rejected

- Removing the idle arm: it still guards that a null code does not stop a working agent reading online.
- Asserting exact full output lines: brittle to unrelated wording, and the substring plus a reject already tells the
  two paths apart.

## Weakest premise

That the gate's node reader decodes `\t` to a real tab and the gate prints `because` verbatim. If either changed, the
tab arm fails loudly rather than passing, so the risk is a false red, not a false green.

## Tests

- The three changed or new arms, run alone against the real gate: pass. Each against a gate mutant:
  - the timeout `coded = 0` guard removed: the limit-words arm goes red;
  - the per-poll coded branch removed: the trust-words and tab arms go red;
  - the split dropping `because`'s tail after a tab: the tab arm goes red.
- The whole gate test: 101 arms pass (counted from its PASS lines, rc 0).
