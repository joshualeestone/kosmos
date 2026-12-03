# removeall-9731: the board offers Remove everywhere when Kosmos+ takes it

Card: kosmos#9731 (Josh 16:53: Remove everywhere is needed under both options). Owner: Angel.
Pairs with relay #897 (`devices remove --everywhere`, the coordinator's `removes_everywhere`) and a small relay follow-up
that writes `removes_everywhere` into the tunnel's pending.json snapshot.

## Not done by this PR
The button cannot appear until the tunnel writes `removes_everywhere` (a top-level boolean, true only when the
coordinator's poll says so) into pending.json. That writer is Angel's next relay PR (held out of #897). So this PR
says "Addresses #9731", never "Fixes".

## Finished looks like
On a computer whose tunnel and Kosmos+ take it, the Devices list's Remove confirm offers "Remove here" and "Remove
from every computer"; the second removes the device here and asks Kosmos+ to take it off every computer of the
account, and the page says so. Where either side lacks it, the confirm is exactly as before.

## Design
- engine/remote.js: `removesEverywhere()` reads `removes_everywhere === true` from pending.json (no freshness window:
  the ability does not come and go between polls). `devicesList()` carries it. `deviceRemove(id, { everywhere })`
  refuses before asking the tunnel when the flag is not there, adds `--everywhere` otherwise, and turns a tunnel's clap
  refusal of the flag, or of `--coordinator`, into a sentence (never the local-only retry).
- server.js: GET /api/remote/devices carries `removes_everywhere`; POST remove passes `everywhere` only for exactly true.
- web/index.html: the confirm shows the second button only when the list says so; words from `everywhere_asked` and
  `signed_out` (asked, not done; if Kosmos+ has not taken it, the tunnel retries the owed tell, kosmos#6634).

## Who may ask (review 1)
A Remove here takes access away on this computer only, so it stays open to local agents (#4794). Remove everywhere
reaches every computer of the account, so the route takes it only from a person at a Kosmos screen (isViaScreen), never
for this computer's own ids, and the requesting-browser check (#7285) runs for it on every computer, not only cloud
machines: from a Mac it would otherwise take the browser off a cloud machine the same person reaches it by.

## A computer's row (review 11)
Never offered and refused in the engine for a minted `computer:` id: a computer leaves the account by Remove this
computer on itself (Baron 12-02; the coordinator also refuses a computer's own enrolment id, kosmos#9767).

## Rejected
- Falling back to a plain Remove when everywhere is not possible: the person asked for more than that.
- A freshness window like `paused`: a stale snapshot would hide the button after a sleep.

## Weakest premise
That `removes_everywhere` in pending.json implies the installed tunnel has `--everywhere`. True by construction (only
a tunnel with the verb writes it); a rollback under a newer snapshot is refused in words.

Also: nothing hides the button if Kosmos+ stops offering it while the snapshot still says so; each use then reads
"Kosmos+ was not asked", which is true, until the tunnel writes a new snapshot.

## Second weakest premise (review 5)
The requesting-browser check sees only this computer's lists. On another computer, this browser's key can hold an id
this one does not show, so an everywhere Remove of that id could end this browser's way into that computer. Follow-up
kosmos#9767 (relay work, Baron): the far side refuses to remove the key the request came from. Also to confirm there: that a
device not on the asking computer's list still gets an owed tell retried (the page's "keeps asking" sentence).

## Tests
engine/remote.test.js (gate, flag, both old-tunnel refusals, a plain Remove as control), server.test.js (route passes
only true; the list carries the flag), docs/browser-checks/render-device-remove-4824.js (buttons, posted body, words;
control without the flag). Mutations seen red: the gate removed, the --coordinator guard removed, the route taking any
truthy value.

## Copy
"Remove here", "Remove from every computer", and the two result sentences. Mona owns the Devices copy; reversible,
offered to her on the PR.
