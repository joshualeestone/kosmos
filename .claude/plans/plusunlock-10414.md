# plusunlock-10414: a workflow team comes with Kosmos+

Card: kosmos#10414 (child of #9738). Split decided by Splinter on the card: department teams free, a team with a
prebuilt workflow comes with Kosmos+, a non-subscriber sees it and is led to subscribe, the lock is where a team is made.
Stacked on kosmos#10412 (marketfields-10403, April's slice A), where the workflow block first reaches the board.

## Done when
- A workflow team's specs route (the one path that builds a catalogue team) answers 403 with a reason for a computer
  without Kosmos+ (not a member, not signed in, standing never read), before any spec is built; a subscriber builds it.
- Free teams build for everyone and never read Kosmos+.
- The list marks a workflow team `plus: true`, by the lock's own rule (April's tile, no detail read); the detail read carries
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

## Known limits (review round 1, written on the card)
- The lock is on BUILDING the team, not on its content: every board downloads the whole catalogue, workflow teams'
  member briefs included, and POST /api/agents takes any instructions it is given. An agent on a computer without
  Kosmos+ could read the cached catalogue and make the members one at a time. Withholding the content (serving
  workflow briefs only to subscribers) is a catalogue and download change for a separate card;
  filed as kosmos#10415, accepted for the first release (the catalogue repository is public, so a board-only
  lock on the text would protect nothing; what Kosmos+ sells here is the one-step team with its setup).
- A team step retried partway through re-reads the specs route, so a membership that lapses between the lead and a
  later member leaves a partial team. The members already made stay.

## Not here
April draws "Comes with Kosmos+" and wires Add to plusLead() on her marketplace screen (slice B). Company and Cloud
accounts: the board reads only the signed-in account's own standing; what a Company member's own standing is goes on
the card.
