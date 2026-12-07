# plusunlock-10414: a workflow team comes with Kosmos+

Card: kosmos#10414 (child of #9738). Split decided by Splinter on the card: department teams free, a team with a
prebuilt workflow comes with Kosmos+, a non-subscriber sees it and is led to subscribe, the lock is where a team is made.
Stacked on kosmos#10412 (marketfields-10403, April's slice A), where the workflow block first reaches the board.

## Done when
- A workflow team's specs route (the one path that builds a catalogue team) answers 403 with a reason for a computer
  without Kosmos+ (not a member, not signed in, standing never read), before any spec is built; a subscriber builds it.
- Free teams build for everyone and never read Kosmos+.
- The list marks a workflow team `workflow.plus: true` (April's tile, no detail read); the detail read carries
  `plus: { required, have, reason?, because? }` only on a workflow team.
- `plusLead()` on the page opens Settings at Kosmos+ (April's screen calls it from Add).
- Teams already made are never read against it.

## Calls
- Keyed on the RAW catalogue team carrying a workflow block (engine/plusteam.js requires()), so a block the board
  cannot read still locks rather than freeing. No "paid" catalogue field yet; a one-field change later.
- Who has Kosmos+ is remote.kosmosPlus() only, as the own-code route locks; no new way to know it, no payment code.
- Not signed in, or a standing never read, is a no with its own sentence; never fails open.

## Weakest premise
That the specs route is the only path that makes a catalogue team. Checked on this base: teamseed.specs has one
caller (server.js), and nothing else reads a team's workflow. Making agents one at a time from the role picker
builds agents, not the team (no workflow, no brief).

## Not here
April draws "Comes with Kosmos+" and wires Add to plusLead() on her marketplace screen (slice B). Company and Cloud
accounts: the board reads only the signed-in account's own standing; what a Company member's own standing is goes on
the card.
