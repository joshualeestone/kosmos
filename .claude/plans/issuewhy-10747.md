# kosmos#10747: pressing Issue on the Agents page says why each agent is listed

## What was wrong

The Issue tile counts agents whose card does not change: a refused kosmos command (#10454), or a nudge or quota resume Kosmos gave up on (#5154). Pressing the tile showed cards that read only "Idle". The reason was on hover or on the agent's own page.

## What this does

While the Issue filter is on, one block sits above the agents. It says each reason once, with the agents it is true of. Each name opens that agent. An agent's own question is quoted in its words.

- The reason is the server's own code, `needsReason` (`engine/cardlabel.js` reasonOf). Nothing is derived a second time.
- The words are the project page's (`PJ_NEEDS_WHY`). The three it lacks are the iPhone Today's. `BOARD_WHY_MANY` says the same sentence of several agents.
- Filter off, or the Messages filter on: the block is hidden and takes no room.

## Decided

- **Nothing on the tiles.** Josh ruled it twice (#6716, #3729). My first version of the card put a sentence under the pill; it was wrong, and the card says so.
- **Inside the top row, not a body child of its own**, because the one-screen layout reserves a fixed number of those. That layout hides the row, so it shows no block there, as it has no Issue tile to press.
- **No Dismiss.** The project page has one because the engine keeps a dismissal per project. The Agents count has none, and adding one is a different decision.
- **A stalled delivery** has no code of its own from the server ("other"), so the page reads `deliveryStall` for its words. Adding a code would reach iPhones that do not know it.

- **One reason an agent.** An agent with a question and a stalled delivery shows the question, which is the server's own order.
- **Announced politely**, as the project notice is.
- **Two long questions** that read the same once cut are shown whole, as the project notice does (#8215).

## Weakest premise

That one block above is enough with many reasons at once. With twenty agents and ten reasons it is about ten rows before the first card. What would change my mind: a person saying they scrolled past it.

## Checks

- `web.boardissuewhy-10747.test.js`: real status rows, reasons derived by the server's own code, every code it can send has words.
- `docs/browser-checks/render-chip-filters-3423.js` section 6: grid, list, org chart, desktop and phone widths, focus kept over a repaint, a name opens the agent, nothing on a tile.
