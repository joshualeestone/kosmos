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
3. Each member's project instructions gain three short lines: look at project show; hand the request to a member
   listed with the tool, by name in the room; if it is listed for nobody, ask the room who has it, and say so there if
   nobody does.

Names of connections only. A reach answer's account folder and its list of what is missing, and a connection's
route or signed-in account, never leave the board.

"Connected" means a sign-in or a key is stored. Nothing here makes a live check (the search services bill the person
for each one), so the words never say a connection works. "Found working" is used only for what a member itself
recorded as working.

## Changed after review round 1 (four majors, all taken)

1. **A Codex or vendor agent was called "its own Claude account".** The reach answer "nothing is missing" is also
   what a Codex agent gets when the person's Codex app is empty, and "separate account folder" is also a vendor
   agent's. The words now say only what the answer says: "nothing the person's own app has is missing for it", and
   "it runs on a separate account".
2. **"None connected" was said of GitHub and Vercel when only their own tool showed no sign-in.** That is not
   proof of absence (`engine/signedin.js`). They are now named apart: "Kosmos cannot tell without asking the service".
3. **The member lines named no connector, so the card's own check was not met.** A Claude member now carries
   `loads`: the plugin ids and MCP server names of the Claude folder it runs in, read by the same cached reader the
   board's plugin notice uses. The card's check is tested on that read: one member's folder holds a connector, the
   list names that member for it and nobody else; with it gone, nobody is named. The standing instruction no
   longer says to announce "nobody reaches it" from the list alone: it says to ask the room first.
4. **Nothing tested the route's own glue.** It is now one function (`projectConnectionSources`), tested with the
   board's own account and runner reads, and a test pins that the route passes it to the overview.

Also: a member's "found working" now needs every action that member recorded on the service to work, and a service
outside Kosmos says so; the page asks the route when a project opens and then every five minutes, with a
fifteen-second limit on the wait; the section has its own class (the federation one moves focus on its own answers);
an unknown word in the answer reads as not known and cannot throw.

### A call made here: plugin and MCP server names are shown to the room

I first wrote that plugin ids never leave the board. The card asks for exactly the names of connections, and
without them the list cannot answer its own question, so the names of what a member's Claude folder loads are now
in the answer, and any agent's token can read that route. They are names only (a plugin id such as `crm@acme`, an
MCP server's name such as `tickets`): no folder, no account, no key. What still never leaves: the account folder
and the list of what is missing.

Weakest premise of this call: that an MCP server's name is never itself private. A person can name one anything.

### Known limit, said in the words themselves

A connector added only in the person's claude.ai account is in none of the files Kosmos reads. The list says it
is not listed, and the instruction says to ask the room before saying nobody has a tool.

## Changed after review round 2 (one major, taken; minors taken except one)

- **Major: a "name" could be a path, a URL with a password, or a token**, because a plugin or MCP server is keyed by
  whatever a person typed. This was the weakest premise named above, and the reviewer showed it. Only a plain name
  is shown now (letters, digits, space, dot, underscore, hyphen, plus, @; at most 60 characters). Anything else is
  counted ("and 2 more Kosmos does not name here"), so a member is not read as lacking a tool only because its name
  could not be shown. The filter runs where the list is made and again where it is printed.
- More names than the cap of 40 are counted, not dropped in silence.
- A long outside service keeps its whole "(outside Kosmos)" mark.
- Two folder branches had no test (a separate account that misses nothing; a default account pinned to another
  folder). Both are tested now, and removing either branch or its guard turns a test red.
- "Added under Settings, Connections" was wrong for a plugin: the words now say Kosmos's own connections are added
  there, and a plugin or connector in the person's own Claude or Codex app.
- The instruction says to ask the room only if nobody has asked yet, so a room does not get one question per member.
- Five mutations (the name filter, both folder guards, the cannot-tell list, the route passing its sources) each
  turned a test red.

**Not taken:** a Codex agent on the default Codex home has no account row on the board, so its line reads "not
known" where "Codex keeps them out" would be true. The board's own plugin notice has the same gap (it says nothing
there). Fixing the account read is outside this card; the sentence printed is true.

## Review round 3: nothing above minor; the loop ended there

One minor taken: a token can be made of plain characters alone (`ghp_...`, an email address). The bar this codebase
already sets for a name shown to every agent is `engine/connfound.js`'s: a name the diagnostics redactor would change
is refused. The same test now runs on the names a Claude folder loads; a plugin id (`crm@acme`) and a host name pass it.

Left as they are, each a state that predates this branch or is true as worded:

- A found service's name is an agent's free text. `connfound` already refuses paths, emails and long names, and every
  agent already sees these names through `kosmos connections --found`. A sentence shaped like an instruction can be
  recorded as a name; that is a `connfound` gap, not made by this branch, and the page shows it as text.
- "Its Claude folder loads no plugin or MCP server" is read from the account folder's two files. A server in a
  project-level `.mcp.json` is not read. The sentence is about the Claude folder, and the closing lines say to ask
  the room.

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
