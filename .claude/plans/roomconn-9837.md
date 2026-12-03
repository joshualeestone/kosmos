# roomconn-9837: show what a room's members reach

Card: kosmos#9837 (a user's feedback). A person asked a room for work in an outside tool that no member was connected
to. Nobody could take it, and nothing in the room said so, because no member could see what the others reach.

## What the code said before anything was built

The card's premise was that connections belong to members. Two things in the code say otherwise:

- Kosmos's own connections (GitHub, Vercel, the token services) are stored once for the whole computer. Nothing
  records which agent may use which.
- No agent is picked to answer a room. A person's post reaches every member, so there is no "answering agent's note".

What does differ by member: whether the plugins and connectors the person added in their own Claude or Codex app
reach that agent (`engine/pluginreach.js`), and which services that agent has itself found working
(`engine/connfound.js`).

## The call

1. `kosmos project show <id>` (both command lines print through `projectview.renderShow`) gains a Connections part:
   the connections stored on this computer, said once for the room, then one line per member.
2. The project page gains "What this room can reach" under the members, closed until opened.
3. Each member's project instructions gain three short lines: look at project show; hand the request to a member who
   reaches the tool, by name in the room; if nobody does, say so there.

Names of connections only. A reach answer's account folder and plugin ids, and a connection's route or signed-in
account, never leave the board.

"Connected" means a sign-in or a key is stored. Nothing here makes a live check (the search services bill the person
for each one), so the words never say a connection works. "Found working" is used only for what a member itself
recorded as working.

## Rejected

- A new command: it would need a Windows twin, and `project show` already lists the members.
- A live check per connection: it bills the person, and a room view is opened often.
- Per-agent grants of Kosmos connections: a product change, not this card.
- Putting the computer's connections into each agent's instructions: instruction text carries no computer state.
- The card's second ask (a per-room list of files agents made): not taken; left on the card.

## Weakest premise

That the tool in the report was a connector in the person's own app (the only kind that differs by member). If it
was a service Kosmos itself connects, the list still answers "nobody here reaches it", but no member line would have
differed. The report does not say which.

## What would change the call

Kosmos starting to record which agent may use which of its own connections: then the computer's list moves onto the
member lines.

## Not measured

- No real room was asked for a tool nobody reaches; the agent's reply is guided by instruction text, which a test
  cannot make an agent follow.
- The member reach is the same read the board's status makes; it was driven with fixture cards and an injected file
  system, not with this computer's accounts.

## Files

- `engine/roomconnections.js` (new, pure) and `engine/roomconnections-9837.test.js`
- `engine/projectview.js`: `overviewOf` option `connections`; `renderShow`
- `server.js`: the overview route's sources; `memberPluginReach`; `server.room-connections-9837.test.js`
- `engine/projects.js`: the standing lines
- `web/index.html`: `#pj-reach`, `pjReachHtml`, `pjReachPaint`, `pjReachLoad`, `pjReachDue`; `web.room-reach-9837.test.js`
- `docs/browser-checks/render-room-reach-9837.js` (the page check) and its wiring
