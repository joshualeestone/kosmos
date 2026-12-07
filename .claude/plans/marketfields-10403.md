# marketfields-10403: slice A of the marketplace (kosmos#10403, child of #9738)

Josh's go: 2026-12-07 14:20 CST. Claimed for April by Splinter 14:21. The slice plan is on the card (comment 7495005022).

## Measured first (between 14:22 and 14:23 CST)

- catalogue.json: 768,153 bytes, fetched in 0.28 to 0.40 s, against an 8 MiB cap (MAX_BYTES).
- It holds 154 roles, 77 teams, about 6.3 KB per team. JSON.parse from disk takes 0.7 ms.
- The picker reads the stored copy, and refresh() runs in the background. Pictures already use a sha-pinned, fetched-when-shown path (512 KB cap each).


## Change before building

**CHANGE from Josh at 14:23 (card comment 7495064615, relayed by Splinter at 14:24): NO fourth tile.**
- "Create a Team of Agents" itself opens the marketplace when the switch is on. With the switch off, the Team tile goes to today's Team step unchanged.
- The marketplace shows all 77 catalogue teams on day one, on a Departments shelf. The designed job teams and the 3 contributed ones go on a Ready-to-run shelf as each becomes runnable.
- A "from scratch" tile inside the marketplace leads to today's Team step, so nothing a person can do today is lost.
- For slice A this means a shelf (kind) field per team, and a simple brand for the 77 in the current look: an icon and a colour by category.
- "kosmos marketplace on" stays as designed.
- Splinter's weakest premise (on the card): that the from-scratch tile is as easy to find as today's Team step.

So the block below also gains a shelf (Departments or Ready-to-run), plus an icon and a colour per category (the team's group). This is to be redesigned at the start of slice A after the restart.

## The call: an optional `market` block per team

The block lives in a team's source file in kosmos-catalogue (teams/<key>.json). The builder carries it into catalogue.json unchanged once it passes its checks:

```json
"market": {
  "sections": ["Featured"],
  "promise": "One sentence: what the team gets done for you.",
  "setup": [
    { "key": "ap-system", "ask": "Which accounting system do you use?", "help": "optional line", "choices": ["QuickBooks Online", "Xero", "Other"] }
  ]
}
```

- **Category is the team's existing `group`** (its menu heading, already one of team-groups.json's names). No second category list.
- **sections** are named in a new market-sections.json in kosmos-catalogue. A section with no team is a build error, the same rule team-groups.json has.
- **promise** is one line of plain text.
- **setup** holds 1 to 40 questions. The #9768 trial found 35 for two teams, so 40 per team is the ceiling. Each question has a key (lowercase words and hyphens, unique in the team), an ask (plain text), an optional help line, and optional choices (2 to 12 plain-text strings).
- **Text rules:** every string passes the builder's existing guards: no em dash, no template marker or HTML comment, no hidden characters, no web address or angle bracket.
  - This matters beyond the new block. The board's shapeProblem refuses the WHOLE catalogue when anything in teams carries a marker or comment, and older boards do too. So a bad market string that the builder let through would cost every board its catalogue, not just its marketplace.

## The board (kosmos)

- engine/catalogue.js shapeProblem does not check `market`, as with `group` (#5021). A malformed block must never make a board refuse the whole catalogue.
- engine/teamseed.js list() gains `market` for a team whose block is well formed, and drops it otherwise. The marketplace (slice B) lists only teams that have one.
- detail() gains the setup questions.
- Nothing renders yet. This slice adds no switch, because nothing shows.

## Rejected

- **A separate marketplace file** (market.json beside catalogue.json): it needs a second signature, a second fetch and a second freshness rule. The size measurements say one file is fine.
- **A new category list:** groups already sort teams into headings. A second taxonomy would drift from the first.
- **Pictures in this slice:** members' portraits already exist per team. A team picture waits for the brand pass.

## Weakest premise

That 40 questions per team is the right ceiling. The contributor's two workbooks are the test, and slice D measures them before anything is published. Raising the ceiling is a one-line builder change.

## Order

1. kosmos-catalogue PR: the builder accepts and checks `market`, market-sections.json, and tests. No team carries the block yet, so the published catalogue does not change.
2. kosmos PR: teamseed exposes `market` and setup questions, with a test that today's catalogue code accepts a catalogue carrying the block.
