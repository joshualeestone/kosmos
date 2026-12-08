# guestnoinvite-g1: a guest is not offered "Invite someone outside" (Splinter 12-08 item 2, from the guest walk)

## Checks per iteration
- node --test web.guest-no-outside-invite.test.js (8 pass after iteration 1)
- mutants: drop the pjAddPlus check (2 red); owner !== true (unknown arm red); drop the sync close / the aria `on` / the fedMembersLoad sync call (1 red each)

## Ledger
### Iteration 1 (Sonnet, blind)
- W1 FIXED: pjAddMenuSync's `on` also needs !pjAddOutsideRefused(), so a guest's "+" drops aria-haspopup/aria-expanded; fedMembersLoad now runs pjAddMenuSync when its answer lands (the answer does not come with a gate stamp).
- W2 FIXED: a menu open when the refusing answer arrives closes (pjAddMenuSync's close condition), so its outside item cannot be pressed stale.
- N3 no change (no wrong-project use found).
- Guest adding agents: unchanged and named in the comment as not this change's question.
- Tests FIXED: ok:false arm now carries a refusal-shaped body; recorder elements test aria and the stale close, each with an owner control. getClientRects is always truthy in the stub (the off-screen branch is main's, untouched).
- Comments FIXED: "Gap G1" reads as closed.
