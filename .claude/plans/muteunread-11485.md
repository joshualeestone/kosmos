# #11485 follow-up: a muted agent's row keeps its unread count (browser check M8)

## Why
Baron (m17571) asked for an assertion that muting an agent quiets its alerts, not its count: the row in the agent
list must still show the red unread number beside the bell-slash.

## Finished means
docs/browser-checks/render-agentmute-11485.js asserts, in light and dark, that a muted agent with real unread replies
shows its count on its card beside the bell-slash (read off the same element), with a control that it shows a count
unmuted; the check
goes red if the page hides a muted agent's count.

## Design
- Real replies: POST /api/reply as the agent, with a sender token minted into the throwaway board's own store
  (AGENT_WORKFORCE_DATA set before engine/store loads).
- Each scheme starts from zero unread (POST /api/agent/ada/seen), so the dark scheme does not lean on the light one.
- CONTROL: unmuted, one reply, kept by the board, card shows "1".
- M8: mute through PUT /api/agent-notify (never by opening the chat), two more replies, both kept, card shows "3" with the
  bell-slash; then unmute through the same PUT, so M1 still starts with nobody muted.
- Run floor raised 34 -> 46 (six new checks per scheme).
- `// Browser-check-functions: dmBadge mutedMark`, so a PR that edits either function runs this check (probed against
  tools/bc-pr-select.js: a one-line change inside dmBadge selects it, one inside refreshAvatar does not).

## Rejected
- Muting from the chat's button, as the first draft did: the board hides the badge of the last agent opened, whatever
  its mute (kosmos#11757, filed from this work), so M8 failed for a reason unrelated to mute.
- Seeding unread with chat.appendMessage directly: the reply route is what a real agent uses.

## Weakest premise
That PUT /api/agent-notify and the chat button store the same state. M2 and M7 already assert both paths land in
the same place (/api/agent-notify GET and the row's notify field).

## Tests
46 checks pass light and dark. Perturbation: dmBadge made to return nothing for a muted agent turned only M8 red, in
both schemes; the page was restored after.
