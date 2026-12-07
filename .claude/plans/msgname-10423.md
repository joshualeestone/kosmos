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
- The hint is appended only to chat.addressable's "we cannot see an agent by exactly this name" refusal
  (NO_SUCH_AGENT; a test pins the two together).

## Not done
- server.js waits for a just-started agent (#8658) only when the name given is its sessionName; a display name
  for an agent still starting is refused as before and can be sent again.

## Steps
1. [x] displayNameTarget + rewrite/hint in sendWithDelivery.
2. [x] Tests in engine/messages.test.js (5; all fail on main's messages.js).
3. [ ] Review, PR.
