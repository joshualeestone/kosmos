# New Agent straight to the marketplace, with single agents in it (kosmos#11471, desktop and board page)

Josh, 12-19 10:39, on the pictures: "Let's build it". His words and the design calls are on the card. PigeonPete builds
the iPhone half and the shared web/market-layout.json (marketlayout-11471); this branch is web/index.html.

## What a person sees
- New Agent opens the marketplace on Discover. The choice of three stays only where the marketplace is off, or has never
  been seen on. Where it was on, a setting that is slow or cannot be read still opens the marketplace.
- A Teams | Single agents switch heads the left column, Teams first. It changes the categories and the build button;
  Discover is the same page either way. Its Single agents row shows the agents with a face, as in
  Josh's pictures; ready-made roles fill it only when there are fewer than six.
- Every category is one word, in smaller text, under Business and Personal. The catalogue keeps its own headings.
- Build my own team (or agent), Build a swarm where swarms are on, and Import existing agent at the foot.
- A single agent has its own page: what it does, how it starts, Add this agent.

## Calls made while building, and why
- **The choice is never flashed.** It stays blank until the setting is read. After two seconds the marketplace opens
  anyway where it was on last time; elsewhere the choice shows, and a late answer then leaves the person where they are.
- **A role's limit ("Not a lawyer") is on its store page.** It was shown only on the old role screen, which Add now skips.
- **A section or module the page does not know is still listed**, last, under More. A newer catalogue hides no agent.
- **See All on Discover's Single agents row opens every agent by category.** In the prototype it opened Discover again,
  the page the person was already on.
- **Every Back names where it goes**: to the category, to the agent, or All agents from the store's first page.
- **The word Module is gone** from everything a person reads.
- **The page keeps its own tables** rather than fetching market-layout.json, so the store never waits on one more
  request. A test holds the two equal.

- **Agents that could not be downloaded are said** on the Single agents lists, with Try again. Discover says it only on the Single agents side,
  when there is no agent at all or the read that brings the agents with a face failed. Only a computer that could not
  download is told to check it is online.
- **Build and Import do not wait for the list of teams**, and stay on screen on a short window: only the categories scroll.

## Weakest premise
That people find a single agent through the switch. It leaves Discover as it is, so on a phone the change is in the row
of categories under it and is easy to miss.

## Checks
docs/browser-checks/render-marketplace-10403.js (both engines), web.marketplace-subtitle-11102.test.js, the layout test.
