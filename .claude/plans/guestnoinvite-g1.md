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
### Iteration 2 (Opus, blind)
- W1 FIXED: fedInviteOpen refuses a refused project from any caller (the step-up return too); pjAddMenuSync closes an asking step opened before the refusing answer (a code on screen stays).
- N2 FIXED: pjAddMenuSync's comment names all four callers.
- N3 FIXED: the source-regex arm is now behavioural (stubbed fetch, a real fedMembersLoad, owner control). Found while doing it: the stub's body.classList read as "consolidated", whose rail repaint runs the sync anyway, so the arm passed with the call removed; the stub is now the tab layout and the mutant reds it.
- N4 FIXED: fedMembersReset runs pjAddMenuSync, so the next project's "+" is a menu at once (arm + mutant).
- Mutants (6, each red): pjAddPlus check, sync close, aria `on`, fedMembersLoad sync, sheet close, reset sync, plus the fedInviteOpen guard.
