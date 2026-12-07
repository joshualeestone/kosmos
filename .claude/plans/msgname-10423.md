# msgname-10423: kosmos msg takes an agent's display name, and names the closest agent when it cannot

Card: kosmos#10423 (from feedback).

## Finished looks like
`kosmos msg "Ice Cream Kitty" ...` (an exact display name, any case, with spaces or hyphens) reaches that agent
when exactly one agent of ours has that display name. A name that is no agent's still sends nothing, and its
refusal ends with the closest agent name ("; did you mean icecreamkitty? (kosmos msg icecreamkitty ...)"), or
lists up to three when several are close or two share the display name. Both CLIs get it, because the board
does the resolving (engine/messages.js sendWithDelivery); neither CLI checks the name itself.

## Decisions
- Only in the message path, never in chat.resolveCard: resolveCard is shared by many routes and was kept to
  case-only on purpose (#989). A display name is matched exactly (ignoring case and outer spaces), so a name
  that only sanitises to an agent is never sent to; it gets a hint instead.
- Only agents of ours (isNamedOurs) count, as for the router.
- The display name is the card's `name`, the one the page shows: the board's own record when it has one, else the
  agent's instruction file (engine/status.js readIdentity). An agent that edits its file can take a name nobody holds
  and so receive messages sent to it, as room @-names (nameResolves) already deliver by this field. A name two agents
  hold sends nothing.
- A display name never routes when it is spelled as another agent's handle or shown name (agentnames.fleet, every
  agent of this board running or not, compared by takenKey), or when that list cannot be read. Without this,
  `kosmos msg leo` while leo restarts (no card) would reach another agent shown as "Leo" (review 3), and "Kitty"
  would reach a running agent while another shown as Kitty is stopped (review 4).
- The hint goes to the sender only; the record keeps the board's sentence (the conversation screens show it). The
  sender is always one of our agents by then (sendWithDelivery resolves `from` to a card first and refuses anyone
  else), so an unidentified process learns no names from it. The hint never names the sender.
- A sessionName always wins (chat.resolveCard runs first), and a session not ours under the typed name is refused
  as before, with no hint.
- The hint is appended only to chat.addressable's "we cannot see an agent by exactly this name" refusal
  (NO_SUCH_AGENT; a test pins the two together).

## Not done
- The #8658 wait for a just-started agent (server.js /api/msg, knownAgent and startingAgent on body.to) reads the
  name as typed, so a display name never gets that wait; it is refused as before and can be sent again.
  Resolving it there would not help: a starting agent has no roster row yet, so no card carries its display name
  to match. The window is seconds (START_GRACE_MS), and a resend after it reaches the agent.

## Steps
1. [x] displayNameTarget + rewrite/hint in sendWithDelivery.
2. [x] Tests in engine/messages.test.js (10; the five behaviour tests fail on main's messages.js; the handle and shown guards each fail under a mutation that removes them).
3. [ ] Review, PR.
